CREATE TABLE demo_usage (
  scope text NOT NULL,
  bucket text NOT NULL,
  window_start timestamptz NOT NULL,
  used integer NOT NULL DEFAULT 0,
  PRIMARY KEY (scope, bucket, window_start),
  CONSTRAINT demo_usage_nonnegative CHECK (used >= 0)
);
