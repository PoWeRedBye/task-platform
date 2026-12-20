# Optional cost alarm. Budget monitoring and notifications are free (budgets with
# actions are not used here). Budgets only send notifications: they do NOT stop spending.
resource "aws_budgets_budget" "monthly" {
  count        = var.budget_alert_email == "" ? 0 : 1
  name         = "${var.project_name}-${var.environment}-monthly"
  budget_type  = "COST"
  limit_amount = "10"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  # Count usage before credits: on the credit-based free plan, net cost stays $0 until the credits
  # run out, so a budget on net cost would only warn when real money is already being spent.
  cost_types {
    include_credit = false
  }

  dynamic "notification" {
    for_each = [1, 5, 10]
    content {
      comparison_operator        = "GREATER_THAN"
      notification_type          = "ACTUAL"
      threshold                  = notification.value
      threshold_type             = "ABSOLUTE_VALUE"
      subscriber_email_addresses = [var.budget_alert_email]
    }
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    notification_type          = "FORECASTED"
    threshold                  = 5
    threshold_type             = "ABSOLUTE_VALUE"
    subscriber_email_addresses = [var.budget_alert_email]
  }
}
