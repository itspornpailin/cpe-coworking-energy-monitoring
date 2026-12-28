import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  createZone,
  deleteZone,
  getNodeLabels,
  getNodeTimes,
  setZoneColor,
  renameNode,
  renameZone,
  setNodePosition,
  setNodeZone,
  type NodeTimes,
} from "./api/admin";

import {
  getAuthState,
  loginAdmin,
  logoutAdmin,
} from "./api/auth";

import {
  ApiError,
} from "./api/client";

import {
  getAcUnits,
  getEnvironmentNodes,
  getEnvironmentZones,
} from "./api/environment";

import {
  updateLightingRule,
} from "./api/lighting";

import {
  EnvironmentSidebar,
} from "./components/EnvironmentSidebar";

import {
  Header,
} from "./components/Header";

import {
  AcEnergyPanel,
} from "./components/AcEnergyPanel";

import {
  LoginModal,
} from "./components/LoginModal";

import { OccupancyPanel } from "./components/OccupancyPanel";

import { getOccupancy } from "./api/occupancy";

import type { Occupancy } from "./types/occupancy";

import {
  RoomPlanPanel,
} from "./components/RoomPlanPanel";

import {
  SensorEditor,
} from "./components/SensorEditor";

import {
  translations,
} from "./i18n/translations";

import { AwarenessSection } from "./components/AwarenessSection";

import { MoveBar } from "./components/MoveBar";

import { SensorLogPanel } from "./components/SensorLogPanel";

import { SideNav } from "./components/SideNav";

import {
  ADMIN_TABS,
  useTab,
  type TabId,
} from "./lib/tabs";
import { poll } from "./lib/poll";

// Sensors report every 1 to 15 minutes, so 10 seconds is fresh enough.
const POLL_MS = 10_000;

import type {
  Language,
  Theme,
} from "./i18n/translations";

import type {
  AuthState,
} from "./types/auth";

import type {
  AcUnitStatus,
  EnvironmentNode,
  EnvironmentZone,
} from "./types/environment";

type AuthErrorKey =
  | "invalidCredentials"
  | "requestFailed";

const GUEST_AUTH_STATE: AuthState = {
  authenticated: false,
  role: "guest",
  user: null,
};

function getInitialLanguage(): Language {
  return window.localStorage.getItem(
    "cpe-language",
  ) === "th"
    ? "th"
    : "en";
}

function getInitialTheme(): Theme {
  return window.localStorage.getItem(
    "cpe-theme",
  ) === "night"
    ? "night"
    : "day";
}

function App() {
  const [
    language,
    setLanguage,
  ] =
    useState<Language>(
      getInitialLanguage,
    );

  const [
    theme,
    setTheme,
  ] =
    useState<Theme>(
      getInitialTheme,
    );

  const [
    auth,
    setAuth,
  ] =
    useState<AuthState>(
      GUEST_AUTH_STATE,
    );

  const [
    authLoading,
    setAuthLoading,
  ] =
    useState(true);

  const [
    authError,
    setAuthError,
  ] =
    useState<AuthErrorKey | null>(
      null,
    );

  const [
    loginModalOpen,
    setLoginModalOpen,
  ] =
    useState(false);

  const [
    environmentZones,
    setEnvironmentZones,
  ] =
    useState<EnvironmentZone[]>(
      [],
    );

  const [
    environmentNodes,
    setEnvironmentNodes,
  ] =
    useState<EnvironmentNode[]>(
      [],
    );

  const [acUnits, setAcUnits] =
    useState<AcUnitStatus[]>([]);

  const [occupancy, setOccupancy] =
    useState<Occupancy | null>(null);

  const [
    environmentLoading,
    setEnvironmentLoading,
  ] =
    useState(true);

  // True when the last refresh could not reach the server.
  const [loadFailed, setLoadFailed] = useState(false);

  // Admin sensor editing: whether markers can be dragged, and which sensor is selected.
  const [
    editMode,
    setEditMode,
  ] =
    useState(false);

  const [
    selectedNodeId,
    setSelectedNodeId,
  ] =
    useState<string | null>(
      null,
    );

  // The open section (kept in the address), and where "Done" returns to after an admin
  // jumps from the sensor list to the map.
  const [requestedTab, setRequestedTab] = useTab();

  const [
    backTo,
    setBackTo,
  ] =
    useState<TabId | null>(null);

  // The signed-in admin's own sensor names. They are kept with the admin's id, so
  // another admin's names are never shown, even for a moment after a switch.
  const [
    labelState,
    setLabelState,
  ] =
    useState<{
      userId: number;
      names: Record<string, string>;
    } | null>(null);

  const adminId =
    auth.role === "admin"
      ? auth.user?.id
      : undefined;

  const ownNames = useMemo(
    () =>
      adminId !== undefined &&
      labelState?.userId === adminId
        ? labelState.names
        : {},
    [adminId, labelState],
  );

  useEffect(() => {
    if (adminId === undefined) {
      return;
    }

    let cancelled = false;

    getNodeLabels()
      .then((names) => {
        if (!cancelled) {
          setLabelState({
            userId: adminId,
            names,
          });
        }
      })
      .catch(() => {
        // Names stay as they are; the sensors keep their default names.
      });

    return () => {
      cancelled = true;
    };
  }, [adminId]);

  // Environment nodes with this admin's own names applied.
  const namedNodes = useMemo(
    () =>
      environmentNodes.map((node) => ({
        ...node,
        name:
          ownNames[node.nodeId] ??
          node.name,
      })),
    [environmentNodes, ownNames],
  );

  useEffect(() => {
    document.documentElement.dataset.theme =
      theme;

    window.localStorage.setItem(
      "cpe-theme",
      theme,
    );
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang =
      language;

    window.localStorage.setItem(
      "cpe-language",
      language,
    );
  }, [language]);

  const loadAuth =
    useCallback(
      async (
        signal?: AbortSignal,
      ) => {
        try {
          setAuth(
            await getAuthState(
              signal,
            ),
          );

          setAuthError(
            null,
          );
        } catch (error) {
          if (
            error instanceof DOMException &&
            error.name === "AbortError"
          ) {
            return;
          }

          setAuth(
            GUEST_AUTH_STATE,
          );
        } finally {
          if (!signal?.aborted) {
            setAuthLoading(
              false,
            );
          }
        }
      },
      [],
    );

  const loadEnvironment =
    useCallback(
      async (
        signal?: AbortSignal,
      ) => {
        // Zones and nodes load independently, so one failing
        // endpoint never freezes the other part of the page.
        const [
          zones,
          nodes,
          acs,
          people,
        ] =
          await Promise.allSettled([
            getEnvironmentZones(
              signal,
            ),

            getEnvironmentNodes(
              signal,
            ),

            getAcUnits(signal),

            getOccupancy(signal),
          ]);

        if (acs.status === "fulfilled") {
          setAcUnits(acs.value);
        }

        if (people.status === "fulfilled") {
          setOccupancy(people.value);
        }

        if (
          zones.status ===
          "fulfilled"
        ) {
          // Oldest zone first, so a newly added zone goes to the end of the list.
          setEnvironmentZones(
            [...zones.value].sort(
              (a, b) =>
                a.areaId -
                b.areaId,
            ),
          );
        }

        if (
          nodes.status ===
          "fulfilled"
        ) {
          setEnvironmentNodes(
            nodes.value,
          );
        }

        for (const result of [
          zones,
          nodes,
          acs,
          people,
        ]) {
          if (
            result.status ===
              "rejected" &&
            !(
              result.reason instanceof
                DOMException &&
              result.reason.name ===
                "AbortError"
            )
          ) {
            console.error(
              "Unable to load environment data:",
              result.reason,
            );
          }
        }

        if (!signal?.aborted) {
          setEnvironmentLoading(
            false,
          );

          setLoadFailed(
            zones.status === "rejected" ||
              nodes.status === "rejected",
          );
        }
      },
      [],
    );

  useEffect(() => {
    const controller =
      new AbortController();

    void loadAuth(
      controller.signal,
    );

    return () =>
      controller.abort();
  }, [loadAuth]);

  useEffect(() => {
    const controller =
      new AbortController();

    const stop = poll(
      () => void loadEnvironment(controller.signal),
      POLL_MS,
    );

    return () => {
      stop();
      controller.abort();
    };
  }, [loadEnvironment]);

  async function handleAdminLogin(
    username: string,
    password: string,
  ) {
    setAuthLoading(true);
    setAuthError(null);

    try {
      setAuth(
        await loginAdmin({
          username,
          password,
        }),
      );

      setLoginModalOpen(
        false,
      );
    } catch (error) {
      setAuthError(
        error instanceof ApiError &&
          error.status === 401
          ? "invalidCredentials"
          : "requestFailed",
      );
    } finally {
      setAuthLoading(
        false,
      );
    }
  }

  async function handleAdminLogout() {
    setAuthLoading(true);
    setAuthError(null);

    try {
      setAuth(
        await logoutAdmin(),
      );

      setEditMode(false);
      setSelectedNodeId(null);
    } catch {
      setAuthError(
        "requestFailed",
      );
    } finally {
      setAuthLoading(
        false,
      );
    }
  }

  async function handleEnvironmentZoneUpdate(
    areaId: number,
    mode:
      EnvironmentZone["lightingMode"],
    minLux: number,
  ) {
    await updateLightingRule(
      areaId,
      {
        mode,
        minLux,
      },
    );

    await loadEnvironment();
  }

  // Admin sensor editing. Each handler saves, then reloads so the page shows what the server has.
  // Errors are thrown on purpose: SensorEditor shows them to the admin.
  async function handleNodeMove(
    nodeId: string,
    x: number,
    y: number,
  ) {
    // Show the new position straight away so the marker does not jump back
    // while the save is in flight.
    setEnvironmentNodes(
      (current) =>
        current.map((node) =>
          node.nodeId === nodeId
            ? { ...node, x, y }
            : node,
        ),
    );

    setAcUnits((current) =>
      current.map((unit) =>
        unit.nodeId === nodeId
          ? { ...unit, x, y }
          : unit,
      ),
    );

    setOccupancy((current) =>
      current && {
        ...current,
        doors: current.doors.map((door) =>
          door.nodeId === nodeId ? { ...door, x, y } : door,
        ),
      },
    );

    try {
      await setNodePosition(
        nodeId,
        { x, y },
      );
    } finally {
      await loadEnvironment();
    }
  }

  async function handleRemoveFromPlan(
    nodeId: string,
  ) {
    try {
      await setNodePosition(
        nodeId,
        null,
      );
    } finally {
      await loadEnvironment();
    }
  }

  async function handleSetNodeZone(
    nodeId: string,
    zoneId: number | null,
  ) {
    try {
      await setNodeZone(
        nodeId,
        zoneId,
      );
    } finally {
      await loadEnvironment();
    }
  }

  async function handleCreateZone(
    name: string,
  ) {
    await createZone(name);

    await loadEnvironment();
  }

  async function handleRenameZone(
    areaId: number,
    name: string,
  ) {
    try {
      await renameZone(
        areaId,
        name,
      );
    } finally {
      await loadEnvironment();
    }
  }

  async function handleRenameNode(
    nodeId: string,
    name: string,
  ) {
    await renameNode(
      nodeId,
      name,
    );

    if (adminId !== undefined) {
      setLabelState({
        userId: adminId,
        names:
          await getNodeLabels(),
      });
    }
  }

  async function handleSetZoneColor(
    areaId: number,
    color: string,
  ) {
    try {
      await setZoneColor(areaId, color);
    } finally {
      await loadEnvironment();
    }
  }

  async function handleDeleteZone(
    areaId: number,
  ) {
    try {
      await deleteZone(areaId);
    } finally {
      await loadEnvironment();
    }
  }

  const isAdmin =
    auth.role === "admin";

  const [nodeTimes, setNodeTimes] = useState<NodeTimes>({});

  useEffect(() => {
    if (!isAdmin) {
      return;
    }

    const controller = new AbortController();
    // A failed poll keeps the last times; they visibly stop moving.
    const load = () =>
      getNodeTimes(controller.signal).then(setNodeTimes, () => {});

    const stop = poll(load, POLL_MS);

    return () => {
      stop();
      controller.abort();
    };
  }, [isAdmin]);

  // A guest (or a logged-out admin) who opens an admin section sees the overview.
  const tab: TabId =
    !isAdmin &&
    ADMIN_TABS.includes(requestedTab)
      ? "overview"
      : requestedTab;

  function goTab(next: TabId) {
    setEditMode(false);
    setBackTo(null);
    setRequestedTab(next);
    window.scrollTo(0, 0);
  }

  // "Move sensors on the map" in the sensor list opens the map, ready for moving.
  function handleSensorListEditMode(on: boolean) {
    setEditMode(on);
    setBackTo(on ? "sensors" : null);

    if (on) {
      setRequestedTab("overview");
      window.scrollTo(0, 0);
    }
  }

  // The map's own switch.
  function handleMapEditMode(on: boolean) {
    setEditMode(on);

    if (!on) {
      setBackTo(null);
    }
  }

  function finishMove() {
    setEditMode(false);
    setRequestedTab(backTo ?? "overview");
    setBackTo(null);
    window.scrollTo(0, 0);
  }

  const authErrorMessage =
    authError === null
      ? null
      : translations[
          language
        ].auth[authError];

  return (
    <div className="app-shell">
      <Header
        language={language}
        theme={theme}
        role={auth.role}
        authLoading={
          authLoading
        }
        onLanguageChange={
          setLanguage
        }
        onThemeToggle={() =>
          setTheme(
            (current) =>
              current === "day"
                ? "night"
                : "day",
          )
        }
        onLoginClick={() => {
          setAuthError(null);

          setLoginModalOpen(
            true,
          );
        }}
        onLogoutClick={() =>
          void handleAdminLogout()
        }
      />

      <div className="app-body">
      <SideNav
        language={language}
        isAdmin={isAdmin}
        active={tab}
        onSelect={goTab}
      />

      <main className="main-content">
        {loadFailed ? (
          <p className="status-strip is-error" role="alert">
            {translations[language].status.offline}
          </p>
        ) : (
          // The sensor count is for admins; the people count sits on the map card.
          isAdmin && environmentNodes.length > 0 && (
            <p className="status-strip">
              {translations[language].status.reporting}:{" "}
              {environmentNodes.filter((node) => !node.stale).length} /{" "}
              {environmentNodes.length}
            </p>
          )
        )}

        {/* The overview stays mounted, only hidden, so the map keeps its layer choice. */}
        <div className="tab-panel" hidden={tab !== "overview"}>
        {editMode && backTo !== null && (
          <MoveBar
            language={language}
            placing={
              environmentNodes.find(
                (node) =>
                  node.nodeId === selectedNodeId &&
                  (node.x === null || node.y === null),
              )?.name
            }
            onDone={finishMove}
          />
        )}

        <div className="digital-twin-layout">
          <RoomPlanPanel
            nodeTimes={isAdmin ? nodeTimes : undefined}
            language={language}
            zones={
              environmentZones
            }
            nodes={
              namedNodes
            }
            acUnits={acUnits}
            occupancy={occupancy}
            isAdmin={isAdmin}
            onEditModeChange={
              isAdmin
                ? handleMapEditMode
                : undefined
            }
            zonePicker={
              isAdmin
                ? {
                    onAssign:
                      handleSetNodeZone,
                  }
                : undefined
            }
            onRenameZone={
              isAdmin
                ? handleRenameZone
                : undefined
            }
            editing={
              isAdmin && editMode
                ? {
                    selectedId:
                      selectedNodeId,
                    onSelect:
                      setSelectedNodeId,
                    onMove: (
                      nodeId,
                      x,
                      y,
                    ) => {
                      void handleNodeMove(
                        nodeId,
                        x,
                        y,
                      ).catch(
                        (error) =>
                          console.error(
                            "Unable to move sensor:",
                            error,
                          ),
                      );
                    },
                  }
                : undefined
            }
          />

          <EnvironmentSidebar
            language={language}
            role={auth.role}
            zones={
              environmentZones
            }
            loading={
              environmentLoading
            }
            onUpdateZone={
              handleEnvironmentZoneUpdate
            }
          />
        </div>
        </div>

        {tab === "people" && (
          <div className="tab-panel">
            <OccupancyPanel
              language={language}
              count={occupancy?.count ?? null}
              isAdmin={isAdmin}
            />
          </div>
        )}

        {tab === "ac" && isAdmin && (
          <div className="tab-panel">
          <AcEnergyPanel
            language={language}
            nodes={
              namedNodes
            }
            labels={ownNames}
            onRenameNode={
              handleRenameNode
            }
          />
          </div>
        )}

        {tab === "sensors" && isAdmin && (
          <div className="tab-panel">
          <SensorEditor
            language={language}
            nodes={
              namedNodes
            }
            zones={
              environmentZones
            }
            nodeTimes={nodeTimes}
            otherSensors={[...acUnits, ...(occupancy?.doors ?? [])].map(
              (sensor) => ({
                nodeId: sensor.nodeId,
                name: ownNames[sensor.nodeId] ?? sensor.name,
              }),
            )}
            onSetZoneColor={
              handleSetZoneColor
            }
            editMode={editMode}
            onEditModeChange={
              handleSensorListEditMode
            }
            selectedNodeId={
              selectedNodeId
            }
            onSelectNode={
              setSelectedNodeId
            }
            onSetNodeZone={
              handleSetNodeZone
            }
            onRemoveFromPlan={
              handleRemoveFromPlan
            }
            onCreateZone={
              handleCreateZone
            }
            onRenameZone={
              handleRenameZone
            }
            onRenameNode={
              handleRenameNode
            }
            onDeleteZone={
              handleDeleteZone
            }
          />
          </div>
        )}

        {tab === "live" && isAdmin && (
          <div className="tab-panel">
            <SensorLogPanel language={language} />
          </div>
        )}

        {tab === "learn" && (
          <div className="tab-panel">
            <AwarenessSection language={language} />
          </div>
        )}
      </main>
      </div>

      <LoginModal
        open={
          loginModalOpen
        }
        language={
          language
        }
        loading={
          authLoading
        }
        error={
          authErrorMessage
        }
        onClose={() => {
          setLoginModalOpen(
            false,
          );

          setAuthError(
            null,
          );
        }}
        onLogin={(
          username,
          password,
        ) =>
          void handleAdminLogin(
            username,
            password,
          )
        }
      />
    </div>
  );
}

export default App;