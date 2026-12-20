terraform {
  required_version = ">= 1.9.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }

  # State lives in the S3 bucket from infrastructure/bootstrap: versioned, encrypted (SSE-S3),
  # private, TLS only, locked with S3's own lock file. No secrets: the connection string is write-only.
  # Offline checks (make terraform-validate, CI) run `init -backend=false` and never touch it.
  backend "s3" {
    bucket       = "task-platform-tfstate-616407364236"
    key          = "task-platform/prod.tfstate"
    region       = "eu-north-1"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project     = var.project_name
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}
