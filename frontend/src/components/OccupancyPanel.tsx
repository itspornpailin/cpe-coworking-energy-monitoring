import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { getOccupancyHistory } from "../api/occupancy";

import type { Language } from "../i18n/translations";

import type { OccupancyHistory } from "../types/occupancy";

import { useCollapsed } from "../lib/useCollapsed";
import { CollapseToggle } from "./CollapseToggle";

interface OccupancyPanelProps {
  language: Language;

  // People in the room now, from the same poll as the map, so both always agree.
  count: number | null;

  // The counting rule is explained to admins; guests get a plain sentence.
  isAdmin: boolean;
}

const RANGES = [24, 168] as const;

const REFRESH_MS = 60_000;

const HOUR_MS = 3_600_000;

const COPY = {
  en: {
    title: "People in the room",
    ranges: { 24: "Last 24 hours", 168: "Last 7 days" },
    note:
      "Counted by the sensors on the two doors: +1 for each person who walks in, −1 for each who walks out. The count goes back to 0 at midnight.",
    guestNote: "How busy the room is, today and this week.",
    now: "Now",
    peak: "Busiest moment",
    people: (count: number) => (count === 1 ? "1 person" : `${count} people`),
    empty: "No one has been counted in this period yet.",
    loading: "Loading…",
    loadFailed: "The people count history could not be loaded.",
    chartLabel: (hours: number, peak: number) =>
      `Step chart of people in the room over the last ${hours === 24 ? "24 hours" : "7 days"}. Most at once: ${peak}.`,
  },

  th: {
    title: "จำนวนคนในห้อง",
    ranges: { 24: "24 ชั่วโมงล่าสุด", 168: "7 วันล่าสุด" },
    note:
      "นับจากเซนเซอร์ที่ประตูทั้งสองบาน: +1 เมื่อมีคนเดินเข้า และ −1 เมื่อมีคนเดินออก ตัวเลขจะกลับเป็น 0 ทุกเที่ยงคืน",
    guestNote: "ห้องคนมากหรือน้อยแค่ไหน วันนี้และสัปดาห์นี้",
    now: "ขณะนี้",
    peak: "ช่วงที่คนมากที่สุด",
    people: (count: number) => `${count} คน`,
    empty: "ยังไม่มีการนับคนในช่วงเวลานี้",
    loading: "กำลังโหลด…",
    loadFailed: "โหลดประวัติจำนวนคนไม่ได้",
    chartLabel: (hours: number, peak: number) =>
      `กราฟจำนวนคนในห้อง ${hours === 24 ? "24 ชั่วโมง" : "7 วัน"}ล่าสุด มากที่สุดพร้อมกัน ${peak} คน`,
  },
} as const;

export function OccupancyPanel({
  language,
  count,
  isAdmin,
}: OccupancyPanelProps) {
  const copy = COPY[language];

  const [collapsed, toggleCollapsed] = useCollapsed("occupancy");

  const [hours, setHours] = useState<(typeof RANGES)[number]>(24);
  const [data, setData] = useState<OccupancyHistory | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    const load = () => {
      getOccupancyHistory(hours, controller.signal)
        .then((result) => {
          setData(result);
          setLoadFailed(false);
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setLoadFailed(true);
          }
        });
    };

    load();

    const timer = window.setInterval(load, REFRESH_MS);

    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [hours]);

  const points = useMemo(
    () =>
      (data?.points ?? []).map((point) => ({
        t: Date.parse(point.at),
        count: point.count,
      })),
    [data],
  );

  const peak = points.reduce((most, point) => Math.max(most, point.count), 0);

  const locale = language === "th" ? "th-TH" : "en-GB";

  const timeFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        hour: "2-digit",
        minute: "2-digit",
      }),
    [locale],
  );

  const dayFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric" }),
    [locale],
  );

  const fullFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
      }),
    [locale],
  );

  // Ticks on round hours (every 4 h) or at each midnight (7 days), not wherever they fall.
  const ticks = useMemo(() => {
    if (points.length === 0) {
      return [];
    }

    const first = points[0].t;
    const last = points[points.length - 1].t;
    const start = new Date(first);

    if (hours === 24) {
      start.setMinutes(0, 0, 0);
    } else {
      start.setHours(0, 0, 0, 0);
    }

    const step = hours === 24 ? 4 * HOUR_MS : 24 * HOUR_MS;
    const result: number[] = [];

    for (let t = start.getTime(); t <= last; t += step) {
      if (t >= first) {
        result.push(t);
      }
    }

    return result;
  }, [points, hours]);

  return (
    <section className="room-card energy occupancy" aria-labelledby="occupancy-title">
      <div className="energy-header">
        <div className="panel-heading">
          <h2 id="occupancy-title">{copy.title}</h2>

          <CollapseToggle
            language={language}
            title={copy.title}
            collapsed={collapsed}
            onToggle={toggleCollapsed}
            controls="occupancy-body"
          />
        </div>
      </div>

      <div id="occupancy-body" className="collapsible-body" hidden={collapsed}>
        <div className="energy-ranges" role="group">
          {RANGES.map((range) => (
            <button
              key={range}
              type="button"
              aria-pressed={hours === range}
              onClick={() => setHours(range)}
            >
              {copy.ranges[range]}
            </button>
          ))}
        </div>

        <p className="energy-note">{isAdmin ? copy.note : copy.guestNote}</p>

        <dl className="occupancy-figures">
          <div>
            <dt>{copy.now}</dt>
            <dd>{count === null ? "—" : copy.people(count)}</dd>
          </div>

          <div>
            <dt>{copy.peak}</dt>
            <dd>{data === null ? "—" : copy.people(peak)}</dd>
          </div>
        </dl>

        {loadFailed && (
          <p className="energy-error" role="alert">
            {copy.loadFailed}
          </p>
        )}

        {data === null ? (
          !loadFailed && <p className="energy-note">{copy.loading}</p>
        ) : peak === 0 ? (
          <p className="energy-note">{copy.empty}</p>
        ) : (
          <div
            className="occupancy-chart"
            role="img"
            aria-label={copy.chartLabel(hours, peak)}
          >
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: -16 }}>
                <CartesianGrid vertical={false} />

                <XAxis
                  dataKey="t"
                  type="number"
                  domain={["dataMin", "dataMax"]}
                  ticks={ticks}
                  tickFormatter={(t: number) =>
                    hours === 24 ? timeFormat.format(t) : dayFormat.format(t)
                  }
                />

                <YAxis allowDecimals={false} domain={[0, "auto"]} />

                <Tooltip
                  labelFormatter={(t) => fullFormat.format(Number(t))}
                  formatter={(value) => [copy.people(Number(value)), copy.title]}
                />

                {/* The count holds until the next crossing, so the line steps. */}
                <Line
                  type="stepAfter"
                  dataKey="count"
                  dot={false}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </section>
  );
}
