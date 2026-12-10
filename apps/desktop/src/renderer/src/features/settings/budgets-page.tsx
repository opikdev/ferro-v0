import { Button } from '@/components/ui/button'

import { amountText, dollars, parseDollars } from './money'
import { Field, Page, Row, Section } from './parts'
import { saveSettings, useSettings } from './store'

export function BudgetsPage() {
  const spent = useSettings((state) => state.spentToday)
  const settings = useSettings((state) => state.settings)
  if (!settings) return null
  const budget = settings.dailyBudget

  return (
    <Page
      title="Budgets"
      lead="Spend is shown at API prices, even on a subscription, and only Claude Code reports it. At the budget, Ferro starts nothing by itself until tomorrow: no new tasks, no fix rounds. What you send still runs."
    >
      <Section title="Daily">
        <Row title="Daily budget, all projects" detail={`${dollars(spent)} spent today`}>
          <span className="flex items-center gap-1.5 font-mono text-[12px] text-muted-foreground">
            $
            <Field
              label="Daily budget in dollars"
              value={budget === null ? '' : amountText(budget)}
              placeholder="No limit"
              onSave={(text) => saveSettings({ dailyBudget: parseDollars(text) })}
              className="w-28"
            />
          </span>
          {budget !== null && (
            <Button variant="ghost" size="sm" onClick={() => saveSettings({ dailyBudget: null })}>
              Remove
            </Button>
          )}
        </Row>
      </Section>
    </Page>
  )
}
