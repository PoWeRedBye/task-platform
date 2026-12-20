# Flood kill switch: when the API is invoked more than kill_switch_invocations_per_5min times in
# five minutes, the function's reserved concurrency is set to 0. Every request then gets 429 from
# AWS without running (and without costing) anything, until an operator re-enables it:
#   make api-enable   (or: aws lambda delete-function-concurrency --function-name <name>)
# A `terraform apply` also re-enables it (the plan shows reserved_concurrent_executions 0 -> -1).
#
# No custom code: the alarm's state change is an EventBridge event, which starts a Step Functions
# state machine that calls lambda:PutFunctionConcurrency through the AWS SDK integration.
# Cost: $0. One more standard alarm (10 are free), EventBridge events from AWS services are free,
# and each trip uses 2 of the 4,000 free Step Functions state transitions a month.

resource "aws_cloudwatch_metric_alarm" "kill_switch" {
  alarm_name          = "${var.project_name}-${var.environment}-api-kill-switch"
  alarm_description   = "More than ${var.kill_switch_invocations_per_5min} API invocations in 5 minutes: the API is switched off (reserved concurrency 0) until re-enabled with make api-enable."
  namespace           = "AWS/Lambda"
  metric_name         = "Invocations"
  dimensions          = { FunctionName = aws_lambda_function.api.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = var.kill_switch_invocations_per_5min
  treat_missing_data  = "notBreaching"
  # The email says why the API stopped answering; the switch itself is the EventBridge rule below.
  alarm_actions = local.alarms_enabled ? [aws_sns_topic.alarms[0].arn] : []
}

resource "aws_cloudwatch_event_rule" "kill_switch" {
  name        = "${var.project_name}-${var.environment}-api-kill-switch"
  description = "Switch the API off when the kill switch alarm goes into ALARM."
  event_pattern = jsonencode({
    source        = ["aws.cloudwatch"]
    "detail-type" = ["CloudWatch Alarm State Change"]
    detail = {
      alarmName = [aws_cloudwatch_metric_alarm.kill_switch.alarm_name]
      state     = { value = ["ALARM"] }
    }
  })
}

resource "aws_sfn_state_machine" "kill_switch" {
  name     = "${var.project_name}-${var.environment}-api-kill-switch"
  role_arn = aws_iam_role.kill_switch_state_machine.arn
  definition = jsonencode({
    Comment = "Set the API's reserved concurrency to 0 (every invocation is throttled)."
    StartAt = "SwitchOff"
    States = {
      SwitchOff = {
        Type     = "Task"
        Resource = "arn:aws:states:::aws-sdk:lambda:putFunctionConcurrency"
        Parameters = {
          FunctionName                 = aws_lambda_function.api.function_name
          ReservedConcurrentExecutions = 0
        }
        Retry = [{ ErrorEquals = ["States.ALL"], IntervalSeconds = 5, MaxAttempts = 3, BackoffRate = 2 }]
        End   = true
      }
    }
  })
}

resource "aws_cloudwatch_event_target" "kill_switch" {
  rule     = aws_cloudwatch_event_rule.kill_switch.name
  arn      = aws_sfn_state_machine.kill_switch.arn
  role_arn = aws_iam_role.kill_switch_events.arn
}

# State machine: may change the concurrency of the API function only.
data "aws_iam_policy_document" "states_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["states.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "kill_switch_state_machine" {
  name               = "${var.project_name}-${var.environment}-api-kill-switch-sfn"
  assume_role_policy = data.aws_iam_policy_document.states_assume.json
}

data "aws_iam_policy_document" "kill_switch_state_machine" {
  statement {
    actions   = ["lambda:PutFunctionConcurrency"]
    resources = [aws_lambda_function.api.arn]
  }
}

resource "aws_iam_role_policy" "kill_switch_state_machine" {
  name   = "put-api-concurrency"
  role   = aws_iam_role.kill_switch_state_machine.id
  policy = data.aws_iam_policy_document.kill_switch_state_machine.json
}

# EventBridge: may start this state machine only.
data "aws_iam_policy_document" "events_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["events.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "kill_switch_events" {
  name               = "${var.project_name}-${var.environment}-api-kill-switch-events"
  assume_role_policy = data.aws_iam_policy_document.events_assume.json
}

data "aws_iam_policy_document" "kill_switch_events" {
  statement {
    actions   = ["states:StartExecution"]
    resources = [aws_sfn_state_machine.kill_switch.arn]
  }
}

resource "aws_iam_role_policy" "kill_switch_events" {
  name   = "start-kill-switch"
  role   = aws_iam_role.kill_switch_events.id
  policy = data.aws_iam_policy_document.kill_switch_events.json
}
