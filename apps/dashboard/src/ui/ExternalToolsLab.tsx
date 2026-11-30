import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { DashboardApi, LabDefinition, LabResult } from "../lib/api.js";
import { Button } from "./kit/Button.js";
import { Section, useSection } from "./parts.js";
import "./ExternalToolsLab.css";

function subscribeToLocation(notify: () => void) {
  window.addEventListener("hashchange", notify);
  window.addEventListener("popstate", notify);
  return () => {
    window.removeEventListener("hashchange", notify);
    window.removeEventListener("popstate", notify);
  };
}

function selectedLab() {
  return /^#\/?external-tools\/([a-z0-9-]+)$/.exec(window.location.hash)?.[1];
}

export function ExternalToolsLab({ api }: { api: DashboardApi }) {
  const state = useSection(() => api.externalTools(), [api]);
  const id = useSyncExternalStore(subscribeToLocation, selectedLab);

  return (
    <Section state={state}>
      {(labs) => {
        const lab = id ? labs.find((item) => item.id === id) : labs[0];
        return (
          <div className="external-labs">
            <nav className="external-labs__nav" aria-label="Applications des Labs">
              {labs.map((item) => (
                <a
                  key={item.id}
                  href={`#/external-tools/${item.id}`}
                  aria-current={item.id === lab?.id ? "page" : undefined}
                >
                  {item.title}
                </a>
              ))}
            </nav>
            {lab ? <LabPage key={lab.id} api={api} lab={lab} /> : <p>Application introuvable.</p>}
          </div>
        );
      }}
    </Section>
  );
}

const statuses: Record<string, string> = {
  success: "Réussi",
  failed: "Échoué",
  todo: "En attente",
  queued: "En file",
  pending: "En attente",
  running: "En cours",
  in_progress: "En cours",
  in_review: "À relire",
  done: "Terminé",
  blocked: "Bloqué",
  cancelled: "Annulé",
};

function LabPage({ api, lab }: { api: DashboardApi; lab: LabDefinition }) {
  const history = useSection(() => api.labHistory(lab.id), [api, lab.id]);
  const reloadHistory = history.reload;
  const [fields, setFields] = useState<Record<string, string>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<LabResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tracking, setTracking] = useState(false);
  const locked = useRef(false);
  const pending = result !== null && lab.pending.includes(result.status);
  const resultId = result?.id;

  useEffect(() => {
    if (!tracking || !pending || !resultId) return;
    let cancelled = false;
    let timer: number | undefined;
    let remaining = 40;
    const tick = async () => {
      try {
        const next = await api.runLabAction(lab.id, "status", { id: resultId });
        if (cancelled) return;
        setResult(next);
        if (!lab.pending.includes(next.status) || --remaining === 0) {
          setTracking(false);
          reloadHistory();
        } else {
          timer = window.setTimeout(() => void tick(), 3_000);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Suivi indisponible.");
          setTracking(false);
        }
      }
    };
    timer = window.setTimeout(() => void tick(), 3_000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [api, lab, pending, resultId, tracking, reloadHistory]);

  async function launch() {
    if (locked.current || (lab.confirmationRequired && !confirmed) || pending || !lab.available)
      return;
    locked.current = true;
    setBusy(true);
    setConfirmed(false);
    setError("");
    try {
      setResult(await api.runLabAction(lab.id, "run", fields, confirmed));
      setTracking(true);
      reloadHistory();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Lancement indisponible.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function update(name: string, value: string) {
    setFields((previous) => ({ ...previous, [name]: value }));
    setConfirmed(false);
  }

  return (
    <section className="external-labs__page" aria-label={lab.title}>
      <header>
        <h2>{lab.title}</h2>
        <p>{lab.description}</p>
      </header>
      {!lab.available ? (
        <p role="status">Connecteur indisponible.</p>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void launch();
          }}
        >
          {lab.fields.map((field) => (
            <label className="external-labs__field" key={field.name}>
              {field.label}
              {field.kind === "textarea" ? (
                <textarea
                  rows={6}
                  required
                  maxLength={field.maxLength}
                  value={fields[field.name] ?? ""}
                  onChange={(event) => update(field.name, event.target.value)}
                  disabled={busy || pending}
                />
              ) : (
                <input
                  required
                  maxLength={field.maxLength}
                  value={fields[field.name] ?? ""}
                  onChange={(event) => update(field.name, event.target.value)}
                  disabled={busy || pending}
                />
              )}
            </label>
          ))}
          {lab.confirmationRequired && (
            <label className="external-labs__confirm">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                disabled={busy || pending}
              />
              Je confirme le lancement
            </label>
          )}
          <Button
            type="submit"
            variant="primary"
            loading={busy}
            disabled={
              (lab.confirmationRequired && !confirmed) ||
              pending ||
              lab.fields.some(({ name }) => !fields[name]?.trim())
            }
          >
            {lab.action}
          </Button>
        </form>
      )}
      {error && (
        <p className="banner error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <div className="external-labs__result">
          <h3>Résultat</h3>
          <dl>
            {lab.results.map((field) => {
              const value = result[field.key];
              if (field.kind === "details" && Array.isArray(value)) {
                const items = value.filter((item): item is string => typeof item === "string");
                return items.length === 0 ? null : (
                  <div key={field.key}>
                    <dt>{field.label}</dt>
                    <dd>
                      <details>
                        <summary>Voir les détails ({items.length})</summary>
                        <ul>
                          {items.map((item, index) => (
                            <li key={index}>{item}</li>
                          ))}
                        </ul>
                      </details>
                    </dd>
                  </div>
                );
              }
              if (
                typeof value !== "string" &&
                typeof value !== "number" &&
                typeof value !== "boolean"
              )
                return null;
              return (
                <div key={field.key}>
                  <dt>{field.label}</dt>
                  <dd className={field.kind === "text" ? "external-labs__text" : undefined}>
                    {field.key === "status"
                      ? (statuses[result.status] ?? result.status)
                      : typeof value === "boolean"
                        ? value
                          ? "Oui"
                          : "Non"
                        : value}
                  </dd>
                </div>
              );
            })}
          </dl>
          {pending &&
            (tracking ? (
              <p role="status">Suivi en cours…</p>
            ) : (
              <Button
                size="sm"
                onClick={() => {
                  setError("");
                  setTracking(true);
                }}
              >
                Reprendre le suivi
              </Button>
            ))}
        </div>
      )}
      <section className="external-labs__result" aria-label="Historique">
        <h3>Historique</h3>
        <Section state={history}>
          {(entries) =>
            entries.length === 0 ? (
              <p>Aucune exécution.</p>
            ) : (
              <ul className="external-labs__history">
                {entries.map(({ updatedAt, result: item }) => (
                  <li key={item.id}>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        setError("");
                        setResult(item);
                        setTracking(true);
                      }}
                    >
                      {statuses[item.status] ?? item.status} ·{" "}
                      {new Date(updatedAt).toLocaleString("fr-FR")}
                    </Button>
                  </li>
                ))}
              </ul>
            )
          }
        </Section>
      </section>
    </section>
  );
}
