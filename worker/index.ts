import "@/lib/env";
import { sql } from "@/lib/db";
import { actorStore } from "@/lib/ai/actor";
import { refreshAiFlag } from "@/lib/ai";
import { handlers } from "./handlers";
import { scheduleDue } from "./scheduler";
import type { Job } from "./types";

const CONCURRENCY = Number(process.env.WORKER_CONCURRENCY ?? 3);
let running = 0;
let stopping = false;

async function pick(): Promise<Job | null> {
  const [job] = await sql`
    update jobs set status = 'running', started_at = now(), attempts = attempts + 1, progress = 'Bắt đầu'
    where id = (
      select id from jobs where status = 'queued' and run_after <= now()
      order by id for update skip locked limit 1
    )
    returning id, type, project_id, payload, attempts, requested_by`;
  return (job as Job) ?? null;
}

async function runJob(job: Job) {
  running++;
  const started = Date.now();
  console.log(`[job ${job.id}] ${job.type} project=${job.project_id}`);
  try {
    const h = handlers[job.type as keyof typeof handlers];
    if (!h) throw new Error(`Không có handler cho ${job.type}`);
    await refreshAiFlag();
    // Người bấm chạy job đi theo suốt job: gói đăng ký AI chỉ chạy cho chủ tài khoản hoặc lịch tự động
    await actorStore.run({ email: job.requested_by ?? null }, () =>
      h(job, {
        progress: async (msg) => {
          await sql`update jobs set progress = ${msg} where id = ${job.id}`;
        },
      }),
    );
    await sql`update jobs set status = 'done', finished_at = now() where id = ${job.id}`;
    console.log(`[job ${job.id}] xong sau ${Math.round((Date.now() - started) / 1000)}s`);
  } catch (e: any) {
    const msg = String(e?.message ?? e).slice(0, 2000);
    console.error(`[job ${job.id}] lỗi: ${msg}`);
    await sql`update jobs set status = 'failed', finished_at = now(), error = ${msg} where id = ${job.id}`;
  } finally {
    running--;
  }
}

async function loop() {
  // Job bị bỏ dở do worker tắt đột ngột: đưa về hàng chờ
  await sql`update jobs set status = 'queued', progress = 'Chạy lại sau khi worker khởi động' where status = 'running'`;
  let lastSchedule = 0;
  console.log(`Worker chạy, song song tối đa ${CONCURRENCY} job`);
  while (!stopping) {
    try {
      if (Date.now() - lastSchedule > 60_000) {
        lastSchedule = Date.now();
        await actorStore.run({ email: null }, () => scheduleDue()).catch((e) => console.error("scheduler:", e.message));
      }
      while (running < CONCURRENCY) {
        const job = await pick();
        if (!job) break;
        void runJob(job);
      }
    } catch (e: any) {
      console.error("worker loop:", e.message);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

process.on("SIGINT", () => {
  stopping = true;
  setTimeout(() => process.exit(0), 500);
});
loop();
