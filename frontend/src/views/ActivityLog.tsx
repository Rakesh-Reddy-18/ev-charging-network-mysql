import { useState } from "react";
import { Pause, Play } from "lucide-react";
import ActivityFeed from "../components/ActivityFeed";
import { Btn, Card, inputCls } from "../components/ui";

const ENTITIES = [["", "Everything"], ["user", "Users"], ["vehicle", "Vehicles"], ["tariff", "Tariffs"],
  ["session", "Charging sessions"], ["port", "Ports"], ["station", "Stations"]] as const;

export default function ActivityLog() {
  const [entity, setEntity] = useState("");
  const [paused, setPaused] = useState(false);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-slate-400">
          Every create, update and delete made from the dashboard is stored in the <code className="text-slate-300">activity_log</code> table
          and printed in the backend console. Deleted records keep a full copy of their data. Click a row to expand it.
        </p>
        <div className="flex items-center gap-2">
          <select aria-label="Filter by entity" className={`${inputCls} !w-auto`} value={entity} onChange={(e) => setEntity(e.target.value)}>
            {ENTITIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <Btn onClick={() => setPaused((p) => !p)} aria-pressed={paused}>
            {paused ? <><Play size={14} /> Resume</> : <><Pause size={14} /> Pause</>}
          </Btn>
        </div>
      </div>
      <Card>
        <ActivityFeed entities={entity ? [entity] : undefined} limit={200} paused={paused} />
      </Card>
    </div>
  );
}
