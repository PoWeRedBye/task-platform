terraform {
  required_version = ">= 1.9.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }

  # Local state by design for this project (single operator, no shared runs).
  # The state contains the DATABASE_URL secret in plain text: keep it out of Git
  # (see .gitignore) and on an encrypted disk. Migrate to an S3 backend with
  # encryption and locking before more than one person or pipeline runs apply.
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
