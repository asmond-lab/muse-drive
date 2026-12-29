// 구글 드라이브 업로드 스테이징: 클라이언트가 보낸 파일 바이트를 홈 디렉터리
// 안의 임시 폴더에 써 두면, 에이전트 작업이 그 경로로 `drive +upload`를
// 실행한다(커넥터는 홈 디렉터리 안의 절대 경로만 받는다). 업로드가 끝나면
// 에이전트가 폴더를 지우고, 실패 경로에서는 액션이 remove 계약으로 지운다.
import { definePrivilegedContracts, definePrivilegedHandlers, z } from "@hatch/space-sdk";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export const googleUploadContracts = definePrivilegedContracts({
  stageGoogleUploadFiles: {
    request: z.object({
      slug: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
      batchId: z.string().regex(/^[A-Za-z0-9-]+$/),
      files: z.array(z.object({
        name: z.string().min(1).max(255),
        dataBase64: z.string().min(1),
      })).min(1).max(10),
    }),
    response: z.object({
      dir: z.string(),
      files: z.array(z.object({
        name: z.string(), path: z.string(), size: z.number(),
      })),
    }),
  },
  removeGoogleUploadStaging: {
    request: z.object({
      slug: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
      batchId: z.string().regex(/^[A-Za-z0-9-]+$/),
    }),
    response: z.object({ ok: z.boolean() }),
  },
});

function stagingRoot(slug: string): string {
  return join(homedir(), "workspace", "ts-spaces", slug, ".google-upload-staging");
}

// 경로 구분자·제어문자를 걷어내고, 같은 배치 안에서 겹치는 이름은
// "이름 (2).확장자" 식으로 비켜 준다.
function safeName(raw: string, taken: Set<string>): string {
  const cleaned = raw.replace(/[/\\\u0000-\u001f]/g, "_").replace(/^\.+/, "").trim() || "파일";
  if (!taken.has(cleaned)) { taken.add(cleaned); return cleaned; }
  const dot = cleaned.lastIndexOf(".");
  const base = dot > 0 ? cleaned.slice(0, dot) : cleaned;
  const ext = dot > 0 ? cleaned.slice(dot) : "";
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})${ext}`;
    if (!taken.has(candidate)) { taken.add(candidate); return candidate; }
  }
}

// 하루 넘게 남은 스테이징 폴더(작업이 중간에 끊긴 경우)를 정리한다.
async function pruneOldStaging(root: string): Promise<void> {
  const entries = await readdir(root).catch(() => [] as string[]);
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  for (const entry of entries) {
    const path = join(root, entry);
    const info = await stat(path).catch(() => null);
    if (info && info.mtimeMs < cutoff) {
      await rm(path, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

export const googleUploadHandlers = definePrivilegedHandlers(googleUploadContracts, {
  async stageGoogleUploadFiles(args) {
    const root = stagingRoot(args.slug);
    await mkdir(root, { recursive: true });
    await pruneOldStaging(root);
    const dir = join(root, args.batchId);
    await mkdir(dir, { recursive: true });
    const taken = new Set<string>();
    const files: { name: string; path: string; size: number }[] = [];
    for (const f of args.files) {
      const name = safeName(f.name, taken);
      const bytes = Buffer.from(f.dataBase64, "base64");
      const path = join(dir, name);
      await writeFile(path, bytes);
      files.push({ name, path, size: bytes.length });
    }
    return { dir, files };
  },
  async removeGoogleUploadStaging(args) {
    await rm(join(stagingRoot(args.slug), args.batchId), { recursive: true, force: true })
      .catch(() => undefined);
    return { ok: true };
  },
});
