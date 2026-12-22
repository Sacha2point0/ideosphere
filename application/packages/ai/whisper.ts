import { execFile } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { mkdtemp, writeFile, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { whisperModel } from "../contracts";
const run = promisify(execFile);

// The host alone chooses the executable, weights and temporary paths.
export class Whisper {
  private cli: string;
  private weights: string;
  private ffmpeg: string;
  constructor(env: NodeJS.ProcessEnv) {
    const dir = env.WHISPER_DIR || (env.IDEOSPHERE_HOME && join(env.IDEOSPHERE_HOME, "Whisper"));
    this.cli = dir ? join(dir, "whisper-cli") : "";
    this.weights = dir ? join(dir, `ggml-${whisperModel}.bin`) : "";
    this.ffmpeg = env.FFMPEG_BIN || "/opt/homebrew/bin/ffmpeg";
  }
  ready() {
    try {
      accessSync(this.cli, constants.X_OK);
      accessSync(this.weights, constants.R_OK);
      accessSync(this.ffmpeg, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }
  async transcribe(audio: Blob) {
    const dir = await mkdtemp(join(tmpdir(), "ideosphere-audio-"));
    const input = join(dir, "input"),
      wav = join(dir, "audio.wav"),
      out = join(dir, "result");
    const opts = {
      timeout: 420000,
      maxBuffer: 4_000_000,
      env: { PATH: "/usr/bin:/bin", HOME: dir, TMPDIR: dir },
    };
    try {
      await writeFile(input, new Uint8Array(await audio.arrayBuffer()), { mode: 0o600 });
      await run(
        this.ffmpeg,
        [
          "-nostdin",
          "-loglevel",
          "error",
          "-protocol_whitelist",
          "file",
          "-format_whitelist",
          "mov,mp3,flac,ogg,wav,matroska,webm",
          "-i",
          input,
          "-map",
          "0:a:0",
          "-ar",
          "16000",
          "-ac",
          "1",
          "-c:a",
          "pcm_s16le",
          "-fs",
          "125000000",
          wav,
        ],
        opts,
      );
      const { size } = await stat(wav);
      if (size >= 124900000) throw Error("duration");
      await run(
        this.cli,
        ["-m", this.weights, "-l", "fr", "-t", "4", "-f", wav, "-otxt", "-of", out, "-mc", "0", "-np"],
        opts,
      );
      const text = (await readFile(out + ".txt", "utf8")).trim();
      if (!text) throw Error("empty");
      return text;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
