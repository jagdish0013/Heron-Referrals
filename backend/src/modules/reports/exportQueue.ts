import { Queue } from 'bullmq';

import { env } from '../../config/env.js';
import { getBullMqConnectionOptions } from '../../jobs/pdfExtractionQueue.js';

export const REPORT_EXPORT_QUEUE_NAME = 'report-exports';

export interface ReportExportQueuePayload {
  exportJobId: number;
}

let exportQueue: Queue<ReportExportQueuePayload> | null = null;

function getExportQueue(): Queue<ReportExportQueuePayload> {
  exportQueue ??= new Queue<ReportExportQueuePayload>(REPORT_EXPORT_QUEUE_NAME, {
    connection: getBullMqConnectionOptions(),
    defaultJobOptions: {
      removeOnComplete: 100,
      removeOnFail: 100,
    },
  });
  return exportQueue;
}

export async function enqueueReportExport(payload: ReportExportQueuePayload): Promise<void> {
  if (env.NODE_ENV === 'test') {
    return;
  }

  const queue = getExportQueue();
  await queue.add('generate-csv', payload, { jobId: `export-${String(payload.exportJobId)}` });
}

export async function closeReportExportQueue(): Promise<void> {
  if (exportQueue) {
    await exportQueue.close();
    exportQueue = null;
  }
}
