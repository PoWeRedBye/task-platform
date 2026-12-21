# Email alarms for the public Function URL. Within the AWS free tier: 10 standard alarms and
# 1,000 SNS email notifications per month. The email subscription must be confirmed once from
# the message AWS sends. These alarms only notify; kill-switch.tf is the one that stops the API.
locals {
  alarms_enabled = var.budget_alert_email != ""
}

resource "aws_sns_topic" "alarms" {
  count = local.alarms_enabled ? 1 : 0
  name  = "${var.project_name}-${var.environment}-alarms"
}

resource "aws_sns_topic_subscription" "alarms_email" {
  count     = local.alarms_enabled ? 1 : 0
  topic_arn = aws_sns_topic.alarms[0].arn
  protocol  = "email"
  endpoint  = var.budget_alert_email
}

# A flood of requests to the public URL: the main billing risk of this stack.
resource "aws_cloudwatch_metric_alarm" "invocations_spike" {
  count               = local.alarms_enabled ? 1 : 0
  alarm_name          = "${var.project_name}-${var.environment}-api-invocations-spike"
  alarm_description   = "More than ${var.alarm_invocations_per_hour} API invocations in one hour."
  namespace           = "AWS/Lambda"
  metric_name         = "Invocations"
  dimensions          = { FunctionName = aws_lambda_function.api.function_name }
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.alarm_invocations_per_hour
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms[0].arn]
  ok_actions          = [aws_sns_topic.alarms[0].arn]
}

# Function errors: crashes, timeouts, out-of-memory. Handled HTTP errors (4xx/5xx responses) are
# not function errors and do not count here.
resource "aws_cloudwatch_metric_alarm" "function_errors" {
  count               = local.alarms_enabled ? 1 : 0
  alarm_name          = "${var.project_name}-${var.environment}-api-errors"
  alarm_description   = "The API Lambda function failed (crash, timeout or out of memory)."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.api.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms[0].arn]
  ok_actions          = [aws_sns_topic.alarms[0].arn]
}

# Throttled requests: the account concurrency quota (10) was reached, or the kill switch has set
# the reserved concurrency to 0. Either way, callers got 429 instead of an answer.
resource "aws_cloudwatch_metric_alarm" "throttles" {
  count               = local.alarms_enabled ? 1 : 0
  alarm_name          = "${var.project_name}-${var.environment}-api-throttles"
  alarm_description   = "The API Lambda function throttled requests (concurrency quota reached, or switched off by the kill switch)."
  namespace           = "AWS/Lambda"
  metric_name         = "Throttles"
  dimensions          = { FunctionName = aws_lambda_function.api.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms[0].arn]
  ok_actions          = [aws_sns_topic.alarms[0].arn]
}

# Slow responses that last: p95 duration above the threshold in three 5-minute periods in a row,
# e.g. a slow or overloaded database. Duration excludes the cold start (Init Duration).
resource "aws_cloudwatch_metric_alarm" "latency" {
  count               = local.alarms_enabled ? 1 : 0
  alarm_name          = "${var.project_name}-${var.environment}-api-latency"
  alarm_description   = "API p95 duration above ${var.alarm_p95_duration_ms} ms for 15 minutes."
  namespace           = "AWS/Lambda"
  metric_name         = "Duration"
  dimensions          = { FunctionName = aws_lambda_function.api.function_name }
  extended_statistic  = "p95"
  period              = 300
  evaluation_periods  = 3
  datapoints_to_alarm = 3
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.alarm_p95_duration_ms
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms[0].arn]
  ok_actions          = [aws_sns_topic.alarms[0].arn]
}
