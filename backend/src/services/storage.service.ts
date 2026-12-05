import crypto from 'node:crypto';

import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

import { env } from '../config/env.js';

export interface ObjectStorageService {
  buildReferralPdfObjectKey(organisationId: number): string;
  uploadPdf(objectKey: string, buffer: Buffer): Promise<void>;
  downloadPdf(objectKey: string): Promise<Buffer>;
  deleteObject(objectKey: string): Promise<void>;
  buildExportCsvObjectKey?: (organisationId: number, exportId: number) => string;
  uploadCsv?: (objectKey: string, buffer: Buffer) => Promise<void>;
  downloadObject?: (objectKey: string) => Promise<Buffer>;
}

class S3ObjectStorageService implements ObjectStorageService {
  private readonly client: S3Client;
  private readonly bucket: string;
  private bucketVerified = false;

  constructor() {
    this.bucket = env.MINIO_BUCKET;
    this.client = new S3Client({
      endpoint: env.MINIO_ENDPOINT,
      region: env.MINIO_REGION,
      forcePathStyle: env.MINIO_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: env.MINIO_ACCESS_KEY,
        secretAccessKey: env.MINIO_SECRET_KEY,
      },
    });
  }

  public buildReferralPdfObjectKey(organisationId: number): string {
    return `organisations/${String(organisationId)}/referrals/${crypto.randomUUID()}.pdf`;
  }

  public buildExportCsvObjectKey(organisationId: number, exportId: number): string {
    return `organisations/${String(organisationId)}/exports/${String(exportId)}.csv`;
  }

  private async ensureBucketExists(): Promise<void> {
    if (this.bucketVerified) {
      return;
    }

    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
      this.bucketVerified = true;
    } catch {
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
      this.bucketVerified = true;
    }
  }

  public async uploadPdf(objectKey: string, buffer: Buffer): Promise<void> {
    await this.ensureBucketExists();
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
        Body: buffer,
        ContentType: 'application/pdf',
      }),
    );
  }

  public async uploadCsv(objectKey: string, buffer: Buffer): Promise<void> {
    await this.ensureBucketExists();
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
        Body: buffer,
        ContentType: 'text/csv; charset=utf-8',
      }),
    );
  }

  public async downloadPdf(objectKey: string): Promise<Buffer> {
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
      }),
    );

    if (!response.Body) {
      throw new Error('Object storage returned an empty body');
    }

    const bytes = await response.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  public async deleteObject(objectKey: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
      }),
    );
  }

  public async downloadObject(objectKey: string): Promise<Buffer> {
    return this.downloadPdf(objectKey);
  }
}

export const defaultStorageService: ObjectStorageService = new S3ObjectStorageService();
