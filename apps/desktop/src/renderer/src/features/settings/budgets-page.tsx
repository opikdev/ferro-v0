import type { Settings } from '@ferro/protocol'
import { Bar, BarChart, XAxis, YAxis } from 'recharts'

import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart'
import { useFetched } from '@/features/daemon/use-fetched'
import { ProjectTile } from '@/features/threads/project-tile'
import { useThreads } from '@/features/threads/store'

import { amountText, dollars, parseDollars } from './money'
import { Field, Page, Row, Section, Waiting } from './parts'
import { type ProjectWeek, weekByProject } from './spend-history'
import { saveSettings, useSettings } from './store'

const NOT_AN_AMOUNT = 'Type an amount in dollars, such as 25, or leave it empty for no limit.'
const SPEND_CHART: ChartConfig = { spend: { label: 'Spent', color: 'var(--primary)' } }
/** The tooltip's heading: the bar's day. */
function dayLabel(date: unknown): string {
  return typeof date === 'string' ? WEEKDAY.format(new Date(`${date}T12:00`)) : ''
}

/** The tooltip's line: what the bar's day cost, not its floored height. */
function spendText(_value: unknown, _name: unknown, item: { payload?: { micros?: number } }) {
  return <span>{dollars(item.payload?.micros ?? 0)}</span>
}

const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric' })

/** Empty means no limit; anything else has to be an amount. */
function checkAmount(text: string): string | null {
  return text.trim() === '' || parseDollars(text) !== null ? null : NOT_AN_AMOUNT
}

export function BudgetsPage() {
  const spent = useSettings((state) => state.spentToday)
  const settings = useSettings((state) => state.settings)
  const history = useFetched('history', () => window.ferro.request('spend.history', null), spent)

  return (
    <Page
      title="Budgets"
      lead="At a budget, Ferro starts nothing more by itself: no new tasks, no fix rounds, no reviews. What you send still runs."
    >
      {settings === null ? (
        <Waiting />
      ) : (
        <Section
          title="Limits"
          detail="Spend is at API prices, even on a subscription. Only Claude Code reports it."
        >
          <AmountRow
            id="daily-budget"
            title="Daily, all projects"
            detail={`${dollars(spent)} spent today. Starts again at midnight.`}
            field="dailyBudget"
            settings={settings}
          />
          <AmountRow
            id="thread-budget"
            title="Per thread"
            detail="A thread that spent this stops starting work by itself."
            field="threadBudget"
            settings={settings}
          />
          <Row
            id="warn-at"
            title="Warn at"
            detail="Of the daily budget. The spend meter in the sidebar turns amber."
          >
            <Field
              label="Warn at, in percent"
              value={String(settings.warnAt)}
              validate={(text) =>
                /^\d+$/.test(text.trim()) && Number(text) >= 1 && Number(text) <= 100
                  ? null
                  : 'Type a percentage from 1 to 100.'
              }
              onSave={(text) => saveSettings({ warnAt: Number(text) })}
              unit={{ after: '%' }}
              className="w-16 text-right"
            />
          </Row>
        </Section>
      )}
      {history.state === 'loading' && <Waiting />}
      {history.state === 'failed' && <Waiting failed={history.message} />}
      {history.state === 'ready' && (
        <Week days={history.value.map((day) => day.date)} weeks={weekByProject(history.value)} />
      )}
    </Page>
  )
}

function AmountRow({
  id,
  title,
  detail,
  field,
  settings,
}: {
  id: string
  title: string
  detail: string
  field: 'dailyBudget' | 'threadBudget'
  settings: Settings
}) {
  const budget = settings[field]
  return (
    <Row id={id} title={title} detail={detail}>
      <Field
        label={`${title} budget in dollars`}
        value={budget === null ? '' : amountText(budget)}
        placeholder="No limit"
        validate={checkAmount}
        onSave={(text) => saveSettings({ [field]: parseDollars(text) })}
        unit={{ before: '$' }}
        className="w-28"
      />
    </Row>
  )
}

/** The last seven days, per project: a bar for each day, and the week's total. */
function Week({ days, weeks }: { days: readonly string[]; weeks: readonly ProjectWeek[] }) {
  const projects = useThreads((state) => state.projects)
  const week = weeks.reduce((sum, each) => sum + each.total, 0)
  const highest = Math.max(1, ...weeks.flatMap((each) => each.days))
  return (
    <Section title="Last 7 days">
      {weeks.length === 0 && (
        <Row
          id="spend-history"
          title={<span className="text-muted-foreground">Nothing spent this week</span>}
        />
      )}
      {weeks.map((each, index) => {
        const project = projects.find((one) => one.id === each.project)
        return (
          <Row
            key={each.project}
            id={index === 0 ? 'spend-history' : undefined}
            title={
              <span className="flex items-center gap-2">
                {project && <ProjectTile project={project} small />}
                {project?.name ?? 'Removed project'}
              </span>
            }
          >
            <ChartContainer
              aria-hidden
              config={SPEND_CHART}
              className="-mr-px aspect-auto h-6 w-14 flex-none justify-end"
            >
              <BarChart
                data={each.days.map((micros, day) => ({
                  date: days[day],
                  micros,
                  // A floor so a day with spend still shows, and an empty one a faint line.
                  height: Math.max(highest * (micros > 0 ? 0.12 : 0.04), micros),
                  fillOpacity: micros > 0 ? 1 : 0.25,
                }))}
                margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
                // Half the 2px gap on each side of a 6px bar; -mr-px keeps the last bar flush right.
                barCategoryGap={1}
              >
                <ChartTooltip
                  cursor={false}
                  content={
                    <ChartTooltipContent
                      hideIndicator
                      labelFormatter={dayLabel}
                      formatter={spendText}
                    />
                  }
                />
                <Bar
                  dataKey="height"
                  fill="var(--color-spend)"
                  radius={2}
                  isAnimationActive={false}
                />
                <XAxis dataKey="date" hide />
                {/* One scale for every project, so their weeks compare. */}
                <YAxis hide domain={[0, highest]} />
              </BarChart>
            </ChartContainer>
            <span className="w-16 text-right font-mono text-[12px] tabular-nums">
              {dollars(each.total)}
            </span>
            <span className="w-10 text-right font-mono text-[12px] text-muted-foreground tabular-nums">
              {Math.round((each.total / week) * 100)}%
            </span>
          </Row>
        )
      })}
    </Section>
  )
}
