import { Stack, type StackProps } from "aws-cdk-lib";
import * as budgets from "aws-cdk-lib/aws-budgets";
import type { Construct } from "constructs";

export interface BudgetStackProps extends StackProps {
  /** Monthly limit in US dollars, measured on usage before credits. */
  monthlyLimitUsd: number;
  alertEmail: string;
  /** AWS service names (as Cost Explorer shows them) that this budget ignores. */
  excludeServices?: string[];
}

// One account-level budget. It counts what the account would pay without the
// promotional credits, so the alert fires while credits are still hiding the bill.
// Kiro (the coding assistant) is billed through the same account, so it is excluded:
// this budget is meant to watch what CodeTrail itself runs on.
export class BudgetStack extends Stack {
  constructor(scope: Construct, id: string, props: BudgetStackProps) {
    super(scope, id, props);

    const subscribers = [{ subscriptionType: "EMAIL", address: props.alertEmail }];
    const notify = (notificationType: "ACTUAL" | "FORECASTED", threshold: number) => ({
      notification: {
        notificationType,
        comparisonOperator: "GREATER_THAN",
        threshold,
        thresholdType: "PERCENTAGE",
      },
      subscribers,
    });

    new budgets.CfnBudget(this, "MonthlyBudget", {
      budget: {
        budgetName: `codetrail-monthly-${props.monthlyLimitUsd}-usd`,
        budgetType: "COST",
        timeUnit: "MONTHLY",
        budgetLimit: { amount: props.monthlyLimitUsd, unit: "USD" },
        costTypes: { includeCredit: false, includeRefund: false },
        filterExpression: props.excludeServices?.length
          ? { not: { dimensions: { key: "SERVICE", values: props.excludeServices, matchOptions: ["EQUALS"] } } }
          : undefined,
      },
      notificationsWithSubscribers: [notify("ACTUAL", 50), notify("ACTUAL", 80), notify("ACTUAL", 100), notify("FORECASTED", 100)],
    });
  }
}
