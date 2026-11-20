import type { PoolClient } from 'pg'

const sql = `CREATE TABLE "tutorChunk" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "tutorChunk_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"courseId" text NOT NULL,
	"documentId" text NOT NULL,
	"ordinal" integer NOT NULL,
	"page" integer,
	"heading" text,
	"content" text NOT NULL,
	"tokenCount" integer NOT NULL,
	"embedding" vector(1024) NOT NULL,
	"embeddingModel" text NOT NULL,
	"tsv" tsvector GENERATED ALWAYS AS (to_tsvector('portuguese', "content")) STORED
);
--> statement-breakpoint
CREATE TABLE "tutorDocument" (
	"id" text PRIMARY KEY,
	"courseId" text NOT NULL,
	"lessonId" text,
	"sourceType" text NOT NULL,
	"mediaId" text,
	"title" text NOT NULL,
	"published" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"contentHash" text,
	"chunkCount" integer DEFAULT 0 NOT NULL,
	"embeddingModel" text,
	"claimedAt" timestamp,
	"processedAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "tutorDocument_id_courseId_uq" UNIQUE("id","courseId")
);
--> statement-breakpoint
CREATE TABLE "tutorMessage" (
	"id" text PRIMARY KEY,
	"threadId" text NOT NULL,
	"role" text NOT NULL,
	"mode" text DEFAULT 'chat' NOT NULL,
	"content" text NOT NULL,
	"citations" jsonb DEFAULT '[]' NOT NULL,
	"inputTokens" integer,
	"outputTokens" integer,
	"model" text,
	"finishReason" text,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tutorThread" (
	"id" text PRIMARY KEY,
	"userId" text NOT NULL,
	"courseId" text NOT NULL,
	"title" text NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "course" ADD COLUMN "tutorEnabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "course" ADD COLUMN "tutorPlanId" text;--> statement-breakpoint
CREATE UNIQUE INDEX "tutorChunk_documentId_ordinal_uidx" ON "tutorChunk" ("documentId","ordinal");--> statement-breakpoint
CREATE INDEX "tutorChunk_courseId_idx" ON "tutorChunk" ("courseId");--> statement-breakpoint
CREATE INDEX "tutorChunk_tsv_idx" ON "tutorChunk" USING gin ("tsv");--> statement-breakpoint
CREATE UNIQUE INDEX "tutorDocument_lessonId_uidx" ON "tutorDocument" ("lessonId") WHERE "sourceType" = 'lesson-body';--> statement-breakpoint
CREATE INDEX "tutorDocument_courseId_status_idx" ON "tutorDocument" ("courseId","status");--> statement-breakpoint
CREATE INDEX "tutorDocument_mediaId_idx" ON "tutorDocument" ("mediaId");--> statement-breakpoint
CREATE INDEX "tutorMessage_threadId_createdAt_idx" ON "tutorMessage" ("threadId","createdAt");--> statement-breakpoint
CREATE INDEX "tutorThread_userId_courseId_updatedAt_idx" ON "tutorThread" ("userId","courseId","updatedAt");--> statement-breakpoint
CREATE INDEX "tutorThread_courseId_idx" ON "tutorThread" ("courseId");--> statement-breakpoint
ALTER TABLE "tutorChunk" ADD CONSTRAINT "tutorChunk_document_course_fk" FOREIGN KEY ("documentId","courseId") REFERENCES "tutorDocument"("id","courseId") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "course" ADD CONSTRAINT "course_tutorPlanId_plan_id_fkey" FOREIGN KEY ("tutorPlanId") REFERENCES "plan"("id");--> statement-breakpoint
ALTER TABLE "tutorDocument" ADD CONSTRAINT "tutorDocument_courseId_course_id_fkey" FOREIGN KEY ("courseId") REFERENCES "course"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "tutorDocument" ADD CONSTRAINT "tutorDocument_lessonId_lesson_id_fkey" FOREIGN KEY ("lessonId") REFERENCES "lesson"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "tutorDocument" ADD CONSTRAINT "tutorDocument_mediaId_media_id_fkey" FOREIGN KEY ("mediaId") REFERENCES "media"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "tutorMessage" ADD CONSTRAINT "tutorMessage_threadId_tutorThread_id_fkey" FOREIGN KEY ("threadId") REFERENCES "tutorThread"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "tutorThread" ADD CONSTRAINT "tutorThread_userId_userPublic_id_fkey" FOREIGN KEY ("userId") REFERENCES "userPublic"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "tutorThread" ADD CONSTRAINT "tutorThread_courseId_course_id_fkey" FOREIGN KEY ("courseId") REFERENCES "course"("id") ON DELETE CASCADE;`

export async function up(client: PoolClient) {
  await client.query(sql)
}
