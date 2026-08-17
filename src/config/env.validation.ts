type Environment = Record<string, string | undefined>;

export function validateEnv(config: Environment): Environment {
  const required = ['DATABASE_URL'];
  const missing = required.filter((key) => !config[key]);

  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  if (config.NODE_ENV === 'production' && !config.JWT_SECRET) {
    throw new Error('JWT_SECRET is required in production');
  }

  if (config.NODE_ENV === 'production' && config.JWT_SECRET === 'replace-this-development-secret') {
    throw new Error('JWT_SECRET must be changed in production');
  }

  const port = Number(config.PORT ?? 3000);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error('PORT must be a positive integer');
  }

  const maxImageUploadSizeMb = Number(config.MAX_IMAGE_UPLOAD_SIZE_MB ?? 25);
  if (!Number.isInteger(maxImageUploadSizeMb) || maxImageUploadSizeMb <= 0) {
    throw new Error('MAX_IMAGE_UPLOAD_SIZE_MB must be a positive integer');
  }

  const maxVideoUploadSizeMb = Number(config.MAX_VIDEO_UPLOAD_SIZE_MB ?? 100);
  if (!Number.isInteger(maxVideoUploadSizeMb) || maxVideoUploadSizeMb <= 0) {
    throw new Error('MAX_VIDEO_UPLOAD_SIZE_MB must be a positive integer');
  }

  const smtpPort = Number(config.SMTP_PORT ?? 587);
  if (!Number.isInteger(smtpPort) || smtpPort <= 0) {
    throw new Error('SMTP_PORT must be a positive integer');
  }

  return config;
}
