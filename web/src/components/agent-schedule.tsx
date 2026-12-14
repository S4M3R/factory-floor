import { Clock3, Pause, X } from "lucide-react";
import { useEffect, useState } from "react";
import { displayName, type Agent, type Factory } from "@/lib/factory";
import { eligibleInput, nextRun, usesResearch } from "@/lib/schedule";

const presets = [
  ["0 9 * * *", "Daily at 9 AM"],
  ["0 9 * * 1-5", "Weekdays at 9 AM"],
  ["0 9 * * 1", "Mondays at 9 AM"],
  ["0 * * * *", "Every hour"],
  ["*/15 * * * *", "Every 15 minutes"],
];
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const zones = Intl.supportedValuesOf("timeZone");

function useNextTime(cron: string, timezone: string) {
  const [, refresh] = useState(0);
  const date = cron ? nextRun(cron, timezone) : null;
  const at = date?.getTime();
  useEffect(() => {
    if (!at) return;
    const timer = setTimeout(
      () => refresh((v) => v + 1),
      Math.min(86400000, at - Date.now() + 100),
    );
    return () => clearTimeout(timer);
  }, [at]);
  return date;
}

export function AgentSchedule({
  factory,
  agent,
  update,
}: {
  factory: Factory;
  agent: Agent;
  update: (value: Agent["schedule"]) => void;
}) {
  const saved = agent.schedule;
  const [open, setOpen] = useState(!!saved);
  const [cron, setCron] = useState(saved?.cron ?? presets[0][0]);
  const [custom, setCustom] = useState(
    !presets.some(([value]) => value === cron),
  );
  const [timezone, setTimezone] = useState(saved?.timezone ?? localZone);
  const [task, setTask] = useState(saved?.task ?? "");
  const input = eligibleInput(factory, agent);
  const ideas = usesResearch(agent);

  const expression = cron.trim();
  const date = useNextTime(open && input ? expression : "", timezone);
  if (!open)
    return (
      <button type="button" className="add" onClick={() => setOpen(true)}>
        <Clock3 /> Add schedule
      </button>
    );

  const valid = !!date;
  const brief = ideas ? undefined : task.trim() || undefined;
  const changed =
    expression !== saved?.cron ||
    timezone !== saved.timezone ||
    brief !== saved.task;
  return (
    <form
      aria-label="Agent schedule"
      className="grid-cols-[minmax(0,1fr)]"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && input)
          update({ enabled: true, cron: expression, timezone, task: brief });
      }}
    >
      <h3 className="flex items-center justify-between">
        Schedule
        {saved ? (
          <button type="button" onClick={() => update(undefined)}>
            Remove
          </button>
        ) : (
          <button
            type="button"
            aria-label="Cancel schedule"
            onClick={() => setOpen(false)}
          >
            <X />
          </button>
        )}
      </h3>
      {input ? (
        <>
          <p>
            Each run creates a task in #{displayName(input)} for this agent.
            Runs in production while cloud agents are enabled.
          </p>
          {agent.operation === "ideas" && !ideas && (
            <small>
              Runs from your brief and instructions. Attach Zernio and monid for
              fresh social metrics.
            </small>
          )}
          {ideas ? (
            <small>
              Every run fetches fresh research and incurs monid and model
              charges.
            </small>
          ) : (
            <label>
              Task brief · optional
              <textarea
                maxLength={2000}
                placeholder="Use the agent’s instructions"
                value={task}
                onChange={(event) => setTask(event.target.value)}
              />
            </label>
          )}
          <label>
            Repeat
            <select
              value={custom ? "" : cron}
              onChange={(event) => {
                setCustom(!event.target.value);
                if (event.target.value) setCron(event.target.value);
              }}
            >
              {presets.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
              <option value="">Custom cron…</option>
            </select>
          </label>
          {custom && (
            <label>
              Cron · min hour day month weekday
              <input
                maxLength={100}
                spellCheck={false}
                placeholder="0 9 * * 1-5"
                aria-invalid={!valid}
                value={cron}
                onChange={(event) => setCron(event.target.value)}
              />
              {!valid && (
                <small>Enter a valid five-field cron with a future run.</small>
              )}
            </label>
          )}
          <label>
            Time zone
            <select
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
            >
              {Array.from(new Set([localZone, "UTC", ...zones, timezone])).map(
                (zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ),
              )}
            </select>
          </label>
          {date && (
            <p aria-live="polite">
              Next run ·{" "}
              <time className="text-white" dateTime={date.toISOString()}>
                {date.toLocaleString("en-US", {
                  timeZone: timezone,
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                  timeZoneName: "short",
                })}
              </time>
            </p>
          )}
          {(!saved?.enabled || changed) && (
            <button className="primary h-8" type="submit" disabled={!valid}>
              {saved?.enabled ? "Update schedule" : "Enable schedule"}
            </button>
          )}
        </>
      ) : (
        <small>
          {["editing", "content"].includes(factory.id)
            ? "Connect an unfiltered factory/content queue as the first input. Inboxes, #to-record and channels with a human reviewer are excluded."
            : "Schedules run in the Idea and Editing factories only."}
        </small>
      )}
      {saved?.enabled && (
        <>
          <button
            type="button"
            className="link-row"
            onClick={() => update({ ...saved, enabled: false })}
          >
            <Pause /> Pause schedule
          </button>
          <p>Changing agent type or operation pauses this schedule.</p>
        </>
      )}
    </form>
  );
}
