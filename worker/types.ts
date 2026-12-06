export type Job = { id: number; type: string; project_id: number | null; payload: any; attempts: number; requested_by?: string | null };
export type JobCtx = { progress: (msg: string) => Promise<void> };
export type Handler = (job: Job, ctx: JobCtx) => Promise<void>;
