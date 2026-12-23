import { useState, useMemo } from 'react';
import {
  X, Download, Layout, Layers, Database, BarChart3, Palette, Move, CheckCircle2, FileJson, BookOpen,
} from 'lucide-react';

const SECTIONS = [
  { id: 'sac_guide', label: '0. How to Build in SAC', icon: BookOpen },
  { id: 'overview', label: '1. Dashboard Overview', icon: Layout },
  { id: 'widgets', label: '2. Widget Config', icon: Layers },
  { id: 'bindings', label: '3. Data Bindings', icon: Database },
  { id: 'chart', label: '4. Chart Config', icon: BarChart3 },
  { id: 'styling', label: '5. Styling', icon: Palette },
  { id: 'coordinates', label: '6. Layout Coordinates', icon: Move },
  { id: 'compatibility', label: '7. SAC Compatibility', icon: CheckCircle2 },
  { id: 'export', label: '8. Export JSON', icon: FileJson },
];

const BlueprintViewer = ({ blueprint, onClose }) => {
  const [activeSection, setActiveSection] = useState('sac_guide');
  const widgets = useMemo(() => blueprint?.widgets || [], [blueprint]);
  const [selectedWidgetId, setSelectedWidgetId] = useState(() => widgets[0]?.widgetId || '');

  const selectedWidget = useMemo(
    () => widgets.find((w) => w.widgetId === selectedWidgetId) || widgets[0] || null,
    [widgets, selectedWidgetId],
  );

  if (!blueprint) return null;

  const dash = blueprint.dashboard || {};
  const compatSummary = blueprint.sacCompatibilitySummary || {};

  const handleExport = () => {
    const jsonStr = JSON.stringify(blueprint, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${dash.sourceTechnicalName || 'cds'}_sac_blueprint_v${blueprint.blueprintVersion || '2.0.0'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(16, 42, 67, 0.52)',
        zIndex: 1300,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '18px',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '1160px',
          maxWidth: '96vw',
          height: '86vh',
          background: '#FFFFFF',
          borderRadius: '6px',
          boxShadow: '0 22px 54px rgba(16, 42, 67, 0.28)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div style={{ padding: '12px 18px', background: '#102A43', color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: '0.68rem', color: '#91C9ED', fontWeight: 700 }}>
              SAC DASHBOARD BLUEPRINT v{blueprint.blueprintVersion} • REGISTRY v{blueprint.sacRegistryVersion}
            </div>
            <h3 style={{ margin: '2px 0 0', fontSize: '1.02rem' }}>{dash.dashboardName}</h3>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <button type="button" className="sac-header-btn" onClick={handleExport}>
              <Download size={12} /> Export Blueprint JSON
            </button>
            <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#FFFFFF', cursor: 'pointer' }} aria-label="Close Blueprint Viewer">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* 8 Section Tabs */}
        <div style={{ display: 'flex', gap: '2px', padding: '0 14px', background: '#F4F8FD', borderBottom: '1px solid #D8E5F1', overflowX: 'auto' }}>
          {SECTIONS.map((s) => {
            const Icon = s.icon;
            const active = activeSection === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveSection(s.id)}
                style={{
                  border: 'none',
                  borderBottom: `3px solid ${active ? '#1769C2' : 'transparent'}`,
                  background: active ? '#FFFFFF' : 'transparent',
                  color: active ? '#1769C2' : '#657C93',
                  fontWeight: active ? 700 : 500,
                  fontSize: '0.74rem',
                  padding: '9px 11px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  whiteSpace: 'nowrap',
                }}
              >
                <Icon size={13} /> {s.label}
              </button>
            );
          })}
        </div>

        {/* Main Body: Widget Selector + Detail Pane */}
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: activeSection === 'overview' || activeSection === 'export' ? '1fr' : '280px 1fr', minHeight: 0 }}>
          {activeSection !== 'overview' && activeSection !== 'export' && (
            <div style={{ borderRight: '1px solid #D8E5F1', overflowY: 'auto', background: '#FAFDFE', padding: '10px' }}>
              <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#657C93', marginBottom: '6px', textTransform: 'uppercase' }}>
                Select Widget ({widgets.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {widgets.map((w) => {
                  const sel = w.widgetId === selectedWidget?.widgetId;
                  return (
                    <button
                      key={w.widgetId}
                      type="button"
                      onClick={() => setSelectedWidgetId(w.widgetId)}
                      style={{
                        textAlign: 'left',
                        padding: '7px 9px',
                        borderRadius: '4px',
                        border: `1px solid ${sel ? '#1769C2' : '#E2ECF5'}`,
                        background: sel ? '#EAF3FA' : '#FFFFFF',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ fontSize: '0.76rem', fontWeight: 700, color: sel ? '#1769C2' : '#163A5F' }}>{w.displayTitle}</div>
                      <div style={{ fontSize: '0.67rem', color: '#657C93' }}>{w.widgetType} • {w.dashboardPage}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div style={{ overflowY: 'auto', padding: '16px 20px', fontSize: '0.8rem', color: '#20364D' }}>
            {activeSection === 'sac_guide' && (() => {
              const kpiWidgets = widgets.filter((w) => String(w.widgetType || '').toLowerCase().includes('numeric') || String(w.widgetType || '').toLowerCase().includes('kpi'));
              const chartWidgets = widgets.filter((w) => !kpiWidgets.includes(w));
              const filterList = dash.globalFilters || [];
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{ padding: '12px 14px', background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: '8px' }}>
                    <h4 style={{ margin: '0 0 4px', color: '#163A5F', fontSize: '0.92rem' }}>
                      Step-by-Step Guide: Building &ldquo;{dash.dashboardName}&rdquo; in SAP Analytics Cloud (SAC)
                    </h4>
                    <p style={{ margin: 0, color: '#475569', fontSize: '0.78rem' }}>
                      Follow these steps inside your SAC tenant to recreate this exact dashboard from SAP S/4HANA CDS View <code>{dash.sourceTechnicalName}</code>.
                    </p>
                  </div>

                  <div style={{ padding: '12px 14px', background: '#F8FAFC', border: '1px solid #E2ECF5', borderRadius: '8px' }}>
                    <strong style={{ color: '#1769C2' }}>Step 1 — Connect Data Source in SAC</strong>
                    <ol style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.7 }}>
                      <li>Open <strong>SAP Analytics Cloud</strong> → <strong>Modeler</strong> (or directly inside a new Story) → <strong>Add Data</strong> → <strong>Live Data Connection</strong> (SAP S/4HANA).</li>
                      <li>Select CDS Consumption View / Query: <code>{dash.sourceTechnicalName}</code> ({dash.sourceCdsView}).</li>
                      <li>If the CDS view has input parameters (such as Fiscal Year, Month, or Display Currency), set default prompt values when creating the model/story.</li>
                    </ol>
                  </div>

                  <div style={{ padding: '12px 14px', background: '#F8FAFC', border: '1px solid #E2ECF5', borderRadius: '8px' }}>
                    <strong style={{ color: '#1769C2' }}>Step 2 — Create Story &amp; Header</strong>
                    <ol style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.7 }}>
                      <li>Go to <strong>Stories</strong> → <strong>Create New</strong> → <strong>Responsive Page</strong> (Optimized Design Experience).</li>
                      <li>Add a Header Text widget at the top titled: <strong>{dash.dashboardName}</strong>.</li>
                      <li>Set page canvas background to <code>{dash.backgroundColor || '#F4F8FD'}</code> and theme to <code>{dash.theme || 'SAP Horizon'}</code>.</li>
                    </ol>
                  </div>

                  <div style={{ padding: '12px 14px', background: '#F8FAFC', border: '1px solid #E2ECF5', borderRadius: '8px' }}>
                    <strong style={{ color: '#1769C2' }}>Step 3 — Add Story / Page Filters ({filterList.length} Filters)</strong>
                    <ol style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.7 }}>
                      <li>Click <strong>Insert</strong> → <strong>Input Control</strong> (or Page Filter bar) below the title.</li>
                      {filterList.length > 0 ? (
                        filterList.slice(0, 5).map((f, i) => (
                          <li key={i}>Add Dimension Filter: <strong>{f.label || f.field || f}</strong> (<code>{f.field || f}</code>) with <em>Multiple Selection</em> enabled.</li>
                        ))
                      ) : (
                        <li>Add up to 5 key Dimension Input Controls (e.g., CalendarMonth, SalesOrganization, Division, CalendarYear).</li>
                      )}
                    </ol>
                  </div>

                  <div style={{ padding: '12px 14px', background: '#F8FAFC', border: '1px solid #E2ECF5', borderRadius: '8px' }}>
                    <strong style={{ color: '#1769C2' }}>Step 4 — Add Numeric Point KPIs ({kpiWidgets.length} KPIs in 1 Row)</strong>
                    <ol style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.7 }}>
                      {kpiWidgets.map((w, i) => (
                        <li key={w.widgetId || i}>
                          Insert <strong>Numeric Point</strong> chart titled <strong>{w.displayTitle}</strong> → bind Measure: <code>{(w.dataBindings?.measures || []).join(', ') || 'Primary Measure'}</code> (Aggregation: <code>{w.chartConfig?.aggregation || 'SUM'}</code>).
                        </li>
                      ))}
                    </ol>
                  </div>

                  <div style={{ padding: '12px 14px', background: '#F8FAFC', border: '1px solid #E2ECF5', borderRadius: '8px' }}>
                    <strong style={{ color: '#1769C2' }}>Step 5 — Add Analytical Charts &amp; Tables ({chartWidgets.length} Widgets in 2 Rows)</strong>
                    <ol style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.7 }}>
                      {chartWidgets.map((w, i) => (
                        <li key={w.widgetId || i}>
                          Insert <strong>{w.widgetType}</strong> titled <strong>{w.displayTitle}</strong> → Measure(s): <code>{(w.dataBindings?.measures || []).join(', ') || '—'}</code> | Dimension(s): <code>{(w.dataBindings?.dimensions || []).join(', ') || '—'}</code>.
                        </li>
                      ))}
                    </ol>
                  </div>

                  <div style={{ padding: '12px 14px', background: '#F8FAFC', border: '1px solid #E2ECF5', borderRadius: '8px' }}>
                    <strong style={{ color: '#1769C2' }}>Step 6 — Enable Linked Analysis &amp; Save</strong>
                    <ol style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.7 }}>
                      <li>On each chart, open <strong>More Actions (…) → Linked Analysis → All Widgets on This Page</strong> so clicking any bar or slice filters the dashboard.</li>
                      <li>Save the Story in your target SAC folder and verify prompt binding against live S/4HANA data.</li>
                    </ol>
                  </div>
                </div>
              );
            })()}

            {activeSection === 'overview' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '12px' }}>
                {[
                  ['Dashboard ID', dash.dashboardId],
                  ['Source CDS View', `${dash.sourceCdsView} (${dash.sourceTechnicalName})`],
                  ['Canvas Dimensions', `${dash.canvasWidth} × ${dash.canvasHeight} px`],
                  ['Theme', dash.theme],
                  ['Canvas Background', dash.backgroundColor],
                  ['Filter Panel Background', dash.filterPanelBackgroundColor],
                  ['Header Background', dash.headerBackgroundColor],
                  ['Total Widgets', String(dash.widgetCount)],
                  ['Pages', (dash.pageNavigation || []).map((p) => p.title).join(', ')],
                  ['Global Filters', `${(dash.globalFilters || []).length} discovered filters`],
                ].map(([k, v]) => (
                  <div key={k} style={{ padding: '10px 12px', background: '#F4F8FD', border: '1px solid #D8E5F1', borderRadius: '4px' }}>
                    <div style={{ fontSize: '0.69rem', fontWeight: 700, color: '#657C93', textTransform: 'uppercase' }}>{k}</div>
                    <div style={{ marginTop: '4px', fontWeight: 600, color: '#163A5F' }}>{v}</div>
                  </div>
                ))}
              </div>
            )}

            {activeSection === 'widgets' && selectedWidget && (
              <pre style={{ background: '#F4F8FD', padding: '14px', borderRadius: '5px', border: '1px solid #D8E5F1', overflowX: 'auto' }}>
                {JSON.stringify({
                  widgetId: selectedWidget.widgetId,
                  widgetName: selectedWidget.widgetName,
                  widgetType: selectedWidget.widgetType,
                  dashboardPage: selectedWidget.dashboardPage,
                  displayTitle: selectedWidget.displayTitle,
                  description: selectedWidget.description,
                  position: selectedWidget.position,
                }, null, 2)}
              </pre>
            )}

            {activeSection === 'bindings' && selectedWidget && (
              <pre style={{ background: '#F4F8FD', padding: '14px', borderRadius: '5px', border: '1px solid #D8E5F1', overflowX: 'auto' }}>
                {JSON.stringify(selectedWidget.dataBinding, null, 2)}
              </pre>
            )}

            {activeSection === 'chart' && selectedWidget && (
              <pre style={{ background: '#F4F8FD', padding: '14px', borderRadius: '5px', border: '1px solid #D8E5F1', overflowX: 'auto' }}>
                {JSON.stringify(selectedWidget.chartConfig, null, 2)}
              </pre>
            )}

            {activeSection === 'styling' && selectedWidget && (
              <div>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
                  {Object.entries(selectedWidget.style || {})
                    .filter(([, v]) => typeof v === 'string' && v.startsWith('#'))
                    .map(([k, v]) => (
                      <div key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 8px', border: '1px solid #D8E5F1', borderRadius: '4px', background: '#FFFFFF' }}>
                        <span style={{ width: '14px', height: '14px', borderRadius: '2px', background: v, border: '1px solid #CBD5E1' }} />
                        <span style={{ fontSize: '0.72rem' }}><strong>{k}</strong>: {v}</span>
                      </div>
                    ))}
                </div>
                <pre style={{ background: '#F4F8FD', padding: '14px', borderRadius: '5px', border: '1px solid #D8E5F1', overflowX: 'auto' }}>
                  {JSON.stringify(selectedWidget.style, null, 2)}
                </pre>
              </div>
            )}

            {activeSection === 'coordinates' && selectedWidget && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '8px' }}>
                  {['x', 'y', 'width', 'height', 'zIndex'].map((coord) => (
                    <div key={coord} style={{ padding: '10px', background: '#EAF3FA', border: '1px solid #C8DDF0', borderRadius: '4px', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.68rem', color: '#657C93', textTransform: 'uppercase' }}>{coord}</div>
                      <div style={{ fontSize: '1.1rem', fontWeight: 700, color: '#1769C2' }}>{selectedWidget.position?.[coord]}</div>
                    </div>
                  ))}
                </div>
                <pre style={{ background: '#F4F8FD', padding: '14px', borderRadius: '5px', border: '1px solid #D8E5F1', overflowX: 'auto' }}>
                  {JSON.stringify({ canvas: { width: dash.canvasWidth, height: dash.canvasHeight, origin: 'top-left' }, position: selectedWidget.position }, null, 2)}
                </pre>
              </div>
            )}

            {activeSection === 'compatibility' && selectedWidget && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ padding: '10px 12px', background: '#F4F8FD', border: '1px solid #D8E5F1', borderRadius: '4px' }}>
                  <strong>Summary across {widgets.length} widgets:</strong> Native: {compatSummary.nativeCount ?? 0} · Limited: {compatSummary.limitedCount ?? 0} · Manual: {compatSummary.manualCount ?? 0} · Unsupported: {compatSummary.unsupportedCount ?? 0}
                  <div style={{ fontSize: '0.72rem', color: '#657C93', marginTop: '4px' }}>{compatSummary.importDisclaimer}</div>
                </div>
                <pre style={{ background: '#F4F8FD', padding: '14px', borderRadius: '5px', border: '1px solid #D8E5F1', overflowX: 'auto' }}>
                  {JSON.stringify(selectedWidget.sacCompatibility, null, 2)}
                </pre>
              </div>
            )}

            {activeSection === 'export' && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <span style={{ color: '#657C93' }}>Complete validated JSON blueprint ({widgets.length} widgets)</span>
                  <button type="button" className="btn-generate" onClick={handleExport}>
                    <Download size={15} /> Download Blueprint JSON
                  </button>
                </div>
                <pre style={{ background: '#0F172A', color: '#E2E8F0', padding: '14px', borderRadius: '5px', maxHeight: '56vh', overflow: 'auto', fontSize: '0.73rem' }}>
                  {JSON.stringify(blueprint, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default BlueprintViewer;
