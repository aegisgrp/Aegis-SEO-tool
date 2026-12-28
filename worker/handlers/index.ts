import type { Handler } from "../types";
import type { JobType } from "@/lib/jobs";
import { assignPhases } from "@/lib/roadmap";
import { auditRun } from "./audit";
import { keywordsExpand, keywordsMetrics, keywordsCluster, keywordsQualify, keywordsGscImport } from "./keywords";
import { rankCheck } from "./rank";
import { googleSync } from "./google";
import { trendsScan } from "./trends";
import { contentBrief, contentScore } from "./content";
import { authorityBacklinks, authorityVerifyLinks } from "./authority";
import { reportGenerate } from "./report";
import { fixDocGenerate } from "./fixdoc";
import { recommendSteps } from "./recommend";
import { proposalBuild } from "./proposal";
import { approvalBuild, approvalExport, approvalRevise, approvalVerify } from "./approval";
import { brandDiscover, brandScan } from "./brand";
import { opportunitiesDetect } from "./opportunities";

export const handlers: Record<JobType, Handler> = {
  "audit.run": auditRun,
  "keywords.expand": keywordsExpand,
  "keywords.metrics": keywordsMetrics,
  "keywords.cluster": keywordsCluster,
  "keywords.qualify": keywordsQualify,
  "keywords.gsc_import": keywordsGscImport,
  "rank.check": rankCheck,
  "google.sync": googleSync,
  "trends.scan": trendsScan,
  "content.brief": contentBrief,
  "content.score": contentScore,
  "content.fixdoc": fixDocGenerate,
  "recommend.steps": recommendSteps,
  "proposal.build": proposalBuild,
  "approval.build": approvalBuild,
  "approval.export": approvalExport,
  "approval.verify": approvalVerify,
  "approval.revise": approvalRevise,
  "brand.discover": brandDiscover,
  "brand.scan": brandScan,
  "opportunities.detect": opportunitiesDetect,
  "authority.backlinks": authorityBacklinks,
  "authority.verify_links": authorityVerifyLinks,
  "report.generate": reportGenerate,
  "roadmap.rebuild": async (job) => assignPhases(job.project_id!),
};
