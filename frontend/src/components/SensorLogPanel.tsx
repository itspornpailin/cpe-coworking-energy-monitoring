import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getSensorLogDay, getSensorLogSummary, sensorLogCsvUrl } from "../api/sensorLog";
import type { Language } from "../i18n/translations";
import { poll } from "../lib/poll";
import {
  SENSOR_KINDS,
  acOnShare,
  countDay,
  describeMessage,
  latestPerSensor,
  mergeNewer,
  messageMs,
  overlapStart,
  roomDay,
  withInstalled,
  type SensorDayCount,
  type SensorKind,
  type SensorMessage,
} from "../lib/sensorLog";

const POLL_MS = 10_000;

const KINDS = Object.keys(SENSOR_KINDS) as SensorKind[];

const COPY = {
  en: {
    title: "Sensor live",
    connecting: "Loading…",
    updated: (time: string) =>
      `Updated ${time}. AC sensors send about every minute, room sensors about every 15.`,
    failed: "The sensor log could not be loaded. Trying again every 10 seconds.",
    which: "Which sensors to show",
    kinds: { all: "All sensors", env: "Environment", ac: "AC", door: "Door counting" },
    pick: "Sensor to export",
    pickAll: "All sensors in this tab",
    export: "Export CSV",
    latest: "Latest per sensor",
    hint: "Select a sensor to show or hide its messages.",
    columns: ["Sensor", "Latest value", "AC: ON in last 10 min", "Last seen"],
    share: (on: number, total: number) => `${on} of ${total}`,
    seconds: (n: number) => `${n} s ago`,
    minutes: (n: number) => `${n} min ago`,
    byDate: "Messages by date (newest first)",
    messages: (n: number) => (n === 1 ? "1 message" : `${n} messages`),
    log: ["Time", "Sensor", "Message"],
    empty: "No messages of this kind yet.",
    silent: "No messages yet",
    note: "Gaps are times when nothing was recording.",
  },
  th: {
    title: "ข้อมูลเซนเซอร์สด",
    connecting: "กำลังโหลด…",
    updated: (time: string) =>
      `อัปเดตเมื่อ ${time} น. เซนเซอร์แอร์ส่งประมาณทุก 1 นาที เซนเซอร์ในห้องส่งประมาณทุก 15 นาที`,
    failed: "โหลดบันทึกเซนเซอร์ไม่ได้ กำลังลองใหม่ทุก 10 วินาที",
    which: "เลือกเซนเซอร์ที่จะแสดง",
    kinds: { all: "ทั้งหมด", env: "สภาพแวดล้อม", ac: "แอร์", door: "นับคนที่ประตู" },
    pick: "เซนเซอร์ที่จะส่งออก",
    pickAll: "ทุกเซนเซอร์ในแท็บนี้",
    export: "ส่งออก CSV",
    latest: "ค่าล่าสุดของแต่ละเซนเซอร์",
    hint: "เลือกเซนเซอร์เพื่อแสดงหรือซ่อนข้อความ",
    columns: ["เซนเซอร์", "ค่าล่าสุด", "แอร์: ON ใน 10 นาทีล่าสุด", "พบล่าสุด"],
    share: (on: number, total: number) => `${on} จาก ${total}`,
    seconds: (n: number) => `${n} วินาทีที่แล้ว`,
    minutes: (n: number) => `${n} นาทีที่แล้ว`,
    byDate: "ข้อความตามวันที่ (ใหม่สุดก่อน)",
    messages: (n: number) => `${n} ข้อความ`,
    log: ["เวลา", "เซนเซอร์", "ข้อความ"],
    empty: "ยังไม่มีข้อความประเภทนี้",
    silent: "ยังไม่มีข้อความ",
    note: "ช่วงที่ขาดคือเวลาที่ไม่มีการบันทึก",
  },
} as const;

type Rows = Record<string, SensorMessage[]>;

interface DayLogProps {
  language: Language;
  day: string;
  count: number;
  rows: SensorMessage[] | undefined;
  // A topic prefix, or one whole sensor name.
  filter: string;
  startOpen: boolean;
  // After a failed load, wait for the poll to reach the server again, then retry.
  failed: boolean;
  onOpen: (day: string) => void;
}

// One date. Its rows are loaded and drawn only while it is open.
const DayLog = memo(function DayLog({ language, day, count, rows, filter, startOpen, failed, onOpen }: DayLogProps) {
  const copy = COPY[language];
  const [open, setOpen] = useState(startOpen);

  useEffect(() => {
    if (open && rows === undefined && !failed) {
      onOpen(day);
    }
  }, [open, rows, failed, day, onOpen]);

  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        {day} ({copy.messages(count)})
      </summary>

      {open &&
        (rows === undefined ? (
          <p className="energy-note">{copy.connecting}</p>
        ) : (
          <div className="sensor-log-rows" role="region" aria-label={day} tabIndex={0}>
            <table>
              <thead>
                <tr>
                  {copy.log.map((name) => (
                    <th key={name} scope="col">{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(([time, sensor, payload]) =>
                  sensor.startsWith(filter) ? (
                    <tr key={time + sensor}>
                      <td>{time.slice(11)}</td>
                      <td>{sensor}</td>
                      <td>{payload}</td>
                    </tr>
                  ) : null,
                )}
              </tbody>
            </table>
          </div>
        ))}
    </details>
  );
});

// Same layout as the standalone sensor_live page, fed by the server's log instead of the broker.
export function SensorLogPanel({ language }: { language: Language }) {
  const copy = COPY[language];

  const [kind, setKind] = useState<SensorKind>("all");
  const [picked, setPicked] = useState("");
  const [openSensors, setOpenSensors] = useState<readonly string[]>([]);

  const [summary, setSummary] = useState<{ counts: SensorDayCount[]; latest: SensorMessage[] } | null>(null);
  const [rows, setRows] = useState<Rows>({});
  const [today, setToday] = useState("");
  const [now, setNow] = useState(() => new Date());
  const [failed, setFailed] = useState(false);

  // What the poll has loaded so far; a ref, because the poll must not restart on every row.
  const live = useRef<{ day: string; rows: SensorMessage[] }>({ day: "", rows: [] });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let busy = false;

    async function load() {
      if (busy) {
        return;
      }
      busy = true;

      try {
        const at = new Date();
        const day = roomDay(at);

        if (live.current.day === day) {
          const after = overlapStart(live.current.rows);
          const fetched = await getSensorLogDay(day, after, signal);
          live.current = { day, rows: mergeNewer(live.current.rows, fetched, after) };
          setRows((current) => ({ ...current, [day]: live.current.rows }));
        } else {
          // First load, or a new day has started: read everything again.
          const [nextSummary, nextRows] = await Promise.all([
            getSensorLogSummary(signal),
            getSensorLogDay(day, undefined, signal),
          ]);
          live.current = { day, rows: nextRows };
          setSummary(nextSummary);
          setRows({ [day]: nextRows });
          setToday(day);
        }

        setNow(at);
        setFailed(false);
      } catch {
        if (!signal.aborted) {
          setFailed(true);
        }
      } finally {
        busy = false;
      }
    }

    const stop = poll(() => void load(), POLL_MS);

    return () => {
      stop();
      controller.abort();
      live.current = { day: "", rows: [] };
    };
  }, []);

  const openDay = useCallback((day: string) => {
    getSensorLogDay(day).then(
      (loaded) => setRows((current) => ({ ...current, [day]: loaded })),
      () => setFailed(true),
    );
  }, []);

  const todayRows = useMemo(() => rows[today] ?? [], [rows, today]);

  // Today's counts come from the rows, which are newer than the summary.
  const counts = useMemo(() => {
    const tally = new Map<string, number>();
    for (const [, sensor] of todayRows) {
      tally.set(sensor, (tally.get(sensor) ?? 0) + 1);
    }

    return [
      ...[...tally].map(([sensor, count]) => ({ day: today, sensor, count })),
      ...(summary?.counts ?? []).filter((c) => c.day !== today),
    ];
  }, [summary, todayRows, today]);

  const latest = useMemo(() => withInstalled(latestPerSensor(summary?.latest ?? [], todayRows)), [summary, todayRows]);

  const days = useMemo(() => [...new Set(counts.map((c) => c.day))].sort().reverse(), [counts]);

  const shown = latest.filter(([, sensor]) => sensor.startsWith(SENSOR_KINDS[kind]));

  function selectKind(next: SensorKind) {
    setKind(next);
    if (!picked.startsWith(SENSOR_KINDS[next])) {
      setPicked("");
    }
  }

  function toggleSensor(sensor: string) {
    setOpenSensors((current) =>
      current.includes(sensor) ? current.filter((name) => name !== sensor) : [...current, sensor],
    );
  }

  function lastSeen(time: string) {
    const ms = Math.max(0, now.getTime() - messageMs(time));

    if (time.slice(0, 10) !== today) {
      return time;
    }

    const ago = ms < 60_000 ? copy.seconds(Math.floor(ms / 1000)) : copy.minutes(Math.floor(ms / 60_000));
    return `${time.slice(11)} (${ago})`;
  }

  // The newest date that has messages starts open, like the standalone page.
  function dayLogs(filter: string, match: (sensor: string) => boolean) {
    return days
      .map((day) => ({ day, count: countDay(counts, day, match) }))
      .filter(({ count }) => count > 0)
      .map(({ day, count }, index) => (
        <DayLog
          key={`${filter} ${day}`}
          language={language}
          day={day}
          count={count}
          rows={rows[day]}
          filter={filter}
          startOpen={index === 0}
          failed={failed}
          onOpen={openDay}
        />
      ));
  }

  return (
    <section className="room-card energy sensor-log" aria-labelledby="sensor-log-title">
      <div className="energy-header">
        <h2 id="sensor-log-title">{copy.title}</h2>
      </div>

      {failed ? (
        <p className="energy-error" role="alert">{copy.failed}</p>
      ) : (
        <p className="energy-note">
          {summary === null ? copy.connecting : copy.updated(now.toLocaleTimeString("en-GB", { timeZone: "Asia/Bangkok" }))}
        </p>
      )}

      {summary !== null && (
        <>
          <div className="sensor-log-bar">
            <div className="energy-ranges" role="group" aria-label={copy.which}>
              {KINDS.map((id) => (
                <button key={id} type="button" aria-pressed={kind === id} onClick={() => selectKind(id)}>
                  {copy.kinds[id]}
                </button>
              ))}
            </div>

            <div className="sensor-log-export">
              <select aria-label={copy.pick} value={picked} onChange={(event) => setPicked(event.target.value)}>
                <option value="">{copy.pickAll}</option>
                {shown.map(([, sensor]) => (
                  <option key={sensor}>{sensor}</option>
                ))}
              </select>
              <a className="energy-edit" href={sensorLogCsvUrl(kind, picked)} download>
                {copy.export}
              </a>
            </div>
          </div>

          <h3>{copy.latest}</h3>
          <p className="energy-note">{copy.hint}</p>
          <div className="energy-scroll">
            <table>
              <thead>
                <tr>
                  {copy.columns.map((name) => (
                    <th key={name} scope="col">{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map(([time, sensor, payload]) => {
                  const open = openSensors.includes(sensor);
                  const share = acOnShare(todayRows, sensor, now);

                  return (
                    <Fragment key={sensor}>
                      <tr>
                        <td>
                          <button
                            type="button"
                            className="sensor-log-toggle"
                            aria-expanded={open}
                            onClick={() => toggleSensor(sensor)}
                          >
                            {sensor}
                          </button>
                        </td>
                        <td>{time === "" ? copy.silent : describeMessage(payload)}</td>
                        <td>{share && copy.share(share.on, share.total)}</td>
                        <td>{time === "" ? "—" : lastSeen(time)}</td>
                      </tr>
                      {open && (
                        <tr>
                          <td colSpan={4}>
                            {time === "" ? copy.silent : dayLogs(sensor, (name) => name === sensor)}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          <h3>{copy.byDate}</h3>
          <div>{dayLogs(SENSOR_KINDS[kind], (name) => name.startsWith(SENSOR_KINDS[kind]))}</div>
          <p className="energy-note">{shown.every(([time]) => time === "") ? copy.empty : copy.note}</p>
        </>
      )}
    </section>
  );
}
