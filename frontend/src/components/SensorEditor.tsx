import {
  useState,
} from "react";

import type {
  FormEvent,
} from "react";

import type {
  Language,
} from "../i18n/translations";

import type {
  EnvironmentNode,
  EnvironmentZone,
} from "../types/environment";

import { EditableName } from "./EditableName";

import { timeLines } from "../lib/updatedLabel";
import type { NodeTimes } from "../api/admin";
import { PALETTE, zoneColors } from "../lib/zones";
interface SensorEditorProps {
  language: Language;

  nodes: EnvironmentNode[];
  zones: EnvironmentZone[];
  nodeTimes: NodeTimes;
  // Air conditioners and door counters, listed for their times.
  otherSensors: { nodeId: string; name: string }[];
  onSetZoneColor: (areaId: number, color: string) => Promise<void>;

  editMode: boolean;
  onEditModeChange: (value: boolean) => void;

  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;

  onSetNodeZone: (
    nodeId: string,
    zoneId: number | null,
  ) => Promise<void>;

  onRemoveFromPlan: (nodeId: string) => Promise<void>;

  onCreateZone: (name: string) => Promise<void>;

  onRenameZone: (
    areaId: number,
    name: string,
  ) => Promise<void>;

  // Changes the display name only. The sensor id from the MQTT topic stays.
  onRenameNode: (
    nodeId: string,
    name: string,
  ) => Promise<void>;

  onDeleteZone: (areaId: number) => Promise<void>;
}

const COPY = {
  en: {
    title: "Sensors and zones",

    intro:
      "Choose which zone each sensor belongs to, here or by clicking a sensor on the map. The zone's lux and the map borders follow right away.",

    editOn: "Move sensors on the map",
    editOff: "Done moving",

    editHint:
      "Drag a sensor on the map, or select it and use the arrow keys.",

    placeHint: (name: string) =>
      `Click the map to place ${name}.`,

    sensors: "Sensors",
    otherSensors: "Air conditioners and door counters",
    noData: "No data yet",
    zoneColor: (name: string) => `Colour of ${name}`,
    noSensors: "No sensors have reported yet.",

    zoneFor: (name: string) => `Zone for ${name}`,
    noZone: "No zone",

    onPlan: "On the plan",
    notPlaced: "Not placed",
    removeFromPlan: "Remove from plan",

    zones: "Zones",
    newZone: "New zone name",
    addZone: "Add zone",
    deleteZone: "Delete",

    confirmDelete: (name: string) =>
      `Delete "${name}"? Its sensors will have no zone.`,

    renameZone: (name: string) => `Rename ${name}`,

    renameSensor: (name: string) => `Rename sensor ${name}`,

    failed: "Something went wrong. Please try again.",
  },

  th: {
    title: "เซนเซอร์และโซน",

    intro:
      "เลือกว่าเซนเซอร์แต่ละตัวอยู่ในโซนใด จากที่นี่หรือคลิกเซนเซอร์บนแผนผัง ค่าความสว่างและเส้นแบ่งโซนจะเปลี่ยนตามทันที",

    editOn: "ย้ายเซนเซอร์บนแผนผัง",
    editOff: "เสร็จสิ้น",

    editHint:
      "ลากเซนเซอร์บนแผนผัง หรือเลือกแล้วใช้ปุ่มลูกศร",

    placeHint: (name: string) =>
      `คลิกบนแผนผังเพื่อวาง ${name}`,

    sensors: "เซนเซอร์",
    otherSensors: "เครื่องปรับอากาศและตัวนับคนที่ประตู",
    noData: "ยังไม่มีข้อมูล",
    zoneColor: (name: string) => `สีของ ${name}`,
    noSensors: "ยังไม่มีเซนเซอร์ส่งข้อมูลเข้ามา",

    zoneFor: (name: string) => `โซนของ ${name}`,
    noZone: "ไม่มีโซน",

    onPlan: "อยู่บนแผนผัง",
    notPlaced: "ยังไม่ได้วาง",
    removeFromPlan: "เอาออกจากแผนผัง",

    zones: "โซน",
    newZone: "ชื่อโซนใหม่",
    addZone: "เพิ่มโซน",
    deleteZone: "ลบ",

    confirmDelete: (name: string) =>
      `ลบ "${name}" หรือไม่ เซนเซอร์ในโซนนี้จะไม่มีโซน`,

    renameZone: (name: string) => `เปลี่ยนชื่อ ${name}`,

    renameSensor: (name: string) => `เปลี่ยนชื่อเซนเซอร์ ${name}`,

    failed: "เกิดข้อผิดพลาด กรุณาลองอีกครั้ง",
  },
} as const;

export function SensorEditor({
  language,
  nodes,
  zones,
  nodeTimes,
  otherSensors,
  onSetZoneColor,
  editMode,
  onEditModeChange,
  selectedNodeId,
  onSelectNode,
  onSetNodeZone,
  onRemoveFromPlan,
  onCreateZone,
  onRenameZone,
  onRenameNode,
  onDeleteZone,
}: SensorEditorProps) {
  const copy =
    COPY[language];

  const colors = zoneColors(zones);

  const [
    error,
    setError,
  ] =
    useState<string | null>(null);

  const [
    newZoneName,
    setNewZoneName,
  ] =
    useState("");

  // Runs one admin action and shows its error, if any, instead of throwing.
  async function run(
    action: () => Promise<void>,
  ) {
    setError(null);

    try {
      await action();
    } catch (caught) {
      setError(
        caught instanceof Error &&
          caught.message
          ? caught.message
          : copy.failed,
      );
    }
  }

  function handleAddZone(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    const name =
      newZoneName.trim();

    if (name === "") {
      return;
    }

    void run(async () => {
      await onCreateZone(name);

      setNewZoneName("");
    });
  }

  const selectedUnplaced =
    editMode
      ? nodes.find(
          (node) =>
            node.nodeId ===
              selectedNodeId &&
            (node.x === null ||
              node.y === null),
        )
      : undefined;

  return (
    <section
      className="room-card sensor-editor"
      aria-label={copy.title}
    >
      <div className="sensor-editor-header">
        <div className="panel-heading">
          <h2>{copy.title}</h2>
        </div>

      </div>

      <div
        id="sensor-editor-body"
        className="collapsible-body"
      >
      <button
        type="button"
        className="sensor-editor-toggle"
        aria-pressed={editMode}
        onClick={() =>
          onEditModeChange(
            !editMode,
          )
        }
      >
        {editMode
          ? copy.editOff
          : copy.editOn}
      </button>

      <p className="sensor-editor-note">
        {copy.intro}
      </p>

      {editMode && (
        <p
          className="sensor-editor-note sensor-editor-hint"
          role="status"
        >
          {selectedUnplaced
            ? copy.placeHint(
                selectedUnplaced.name,
              )
            : copy.editHint}
        </p>
      )}

      {error !== null && (
        <p
          className="sensor-editor-error"
          role="alert"
        >
          {error}
        </p>
      )}

      <h3>{copy.sensors}</h3>

      {nodes.length === 0 ? (
        <p className="sensor-editor-note">
          {copy.noSensors}
        </p>
      ) : (
        <ul className="sensor-list">
          {nodes.map((node) => {
            const isPlaced =
              node.x !== null &&
              node.y !== null;

            return (
              <li
                key={node.nodeId}
                className={
                  node.nodeId ===
                  selectedNodeId
                    ? "sensor-row is-selected"
                    : "sensor-row"
                }
              >
                <div className="sensor-name-cell">
                  <EditableName
                    value={node.name}
                    label={copy.renameSensor(
                      node.name,
                    )}
                    failed={copy.failed}
                    allowBlank
                    onSave={(name) =>
                      onRenameNode(
                        node.nodeId,
                        name,
                      )
                    }
                  >
                    <button
                      type="button"
                      className="sensor-name"
                      onClick={() =>
                        onSelectNode(
                          node.nodeId,
                        )
                      }
                    >
                      {node.name}
                    </button>
                  </EditableName>

                  {node.name !==
                    node.nodeId && (
                    <small className="sensor-id">
                      {node.nodeId}
                    </small>
                  )}

                  <small className="sensor-time">
                    {timeLines(nodeTimes[node.nodeId], language).join(" · ") || copy.noData}
                  </small>
                </div>

                <select
                  value={
                    node.zoneId ?? ""
                  }
                  aria-label={copy.zoneFor(
                    node.name,
                  )}
                  onChange={(event) => {
                    const value =
                      event.target.value;

                    void run(() =>
                      onSetNodeZone(
                        node.nodeId,
                        value === ""
                          ? null
                          : Number(
                              value,
                            ),
                      ),
                    );
                  }}
                >
                  <option value="">
                    {copy.noZone}
                  </option>

                  {zones.map((zone) => (
                    <option
                      key={zone.areaId}
                      value={zone.areaId}
                    >
                      {zone.name}
                    </option>
                  ))}
                </select>

                <span className="sensor-state">
                  {isPlaced
                    ? copy.onPlan
                    : copy.notPlaced}
                </span>

                {isPlaced && (
                  <button
                    type="button"
                    className="sensor-action"
                    onClick={() =>
                      void run(() =>
                        onRemoveFromPlan(
                          node.nodeId,
                        ),
                      )
                    }
                  >
                    {copy.removeFromPlan}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {otherSensors.length > 0 && (
        <>
          <h3>{copy.otherSensors}</h3>

          <ul className="zone-list">
            {otherSensors.map((sensor) => (
              <li key={sensor.nodeId} className="other-sensor-row">
                <span>{sensor.name}</span>
                <small className="sensor-time">
                  {timeLines(nodeTimes[sensor.nodeId], language).join(" · ") || copy.noData}
                </small>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>{copy.zones}</h3>

      <ul className="zone-list">
        {zones.map((zone) => (
          <li
            key={`${zone.areaId}-${zone.name}`}
            className="zone-row"
          >
            <input
              type="text"
              defaultValue={zone.name}
              maxLength={60}
              aria-label={copy.renameZone(
                zone.name,
              )}
              onBlur={(event) => {
                const name =
                  event.target.value.trim();

                if (
                  name === "" ||
                  name === zone.name
                ) {
                  event.target.value =
                    zone.name;

                  return;
                }

                void run(() =>
                  onRenameZone(
                    zone.areaId,
                    name,
                  ),
                );
              }}
              onKeyDown={(event) => {
                if (
                  event.key ===
                  "Enter"
                ) {
                  event.currentTarget.blur();
                }
              }}
            />

            <button
              type="button"
              className="sensor-action"
              onClick={() => {
                if (
                  window.confirm(
                    copy.confirmDelete(
                      zone.name,
                    ),
                  )
                ) {
                  void run(() =>
                    onDeleteZone(
                      zone.areaId,
                    ),
                  );
                }
              }}
            >
              {copy.deleteZone}
            </button>

            <div className="zone-swatches" role="group" aria-label={copy.zoneColor(zone.name)}>
              {Object.entries(PALETTE).map(([key, color]) => (
                <button
                  key={key}
                  type="button"
                  className="zone-swatch"
                  style={{ background: color.fill }}
                  aria-label={color[language]}
                  title={color[language]}
                  aria-pressed={colors.get(zone.areaId) === color.fill}
                  onClick={() => void run(() => onSetZoneColor(zone.areaId, key))}
                />
              ))}
            </div>
          </li>
        ))}
      </ul>

      <form
        className="zone-add"
        onSubmit={handleAddZone}
      >
        <input
          type="text"
          value={newZoneName}
          maxLength={60}
          placeholder={copy.newZone}
          aria-label={copy.newZone}
          onChange={(event) =>
            setNewZoneName(
              event.target.value,
            )
          }
        />

        <button
          type="submit"
          className="sensor-action"
          disabled={
            newZoneName.trim() === ""
          }
        >
          {copy.addZone}
        </button>
      </form>
      </div>
    </section>
  );
}
