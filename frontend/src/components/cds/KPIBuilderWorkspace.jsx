import {
  Sparkles, Plus, LayoutDashboard, ArrowUp, ArrowDown, Copy, Trash2, CheckSquare, Square, Pencil, Loader2,
} from 'lucide-react';
import KPICard from '../sac/KPICard';
import KPIGrid from '../sac/KPIGrid';
import { getKPIStatus } from '../../utils/kpiSemantics';

function formatActualVal(val, formatHint, precision = 2) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  if (formatHint === 'percent') return `${n.toFixed(1)}%`;
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(2)} M`;
  if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(1)} K`;
  return n.toLocaleString(undefined, { maximumFractionDigits: precision });
}

const KPIBuilderWorkspace = ({
  scoredKpis = [],
  selectedIds = new Set(),
  onToggleSelect,
  onEditKpi,
  onOpenCustomModal,
  onDuplicateKpi,
  onDeleteKpi,
  onMoveKpi,
  onGenerateWireframe,
  isGenerating,
  generationSource,
  llmIsolation,
}) => {
  const selectedList = scoredKpis.filter((s) => selectedIds.has(s.kpi.kpi_id));
  const aiSelectedCount = selectedList.filter((s) => !s.is_custom).length;
  const customSelectedCount = selectedList.filter((s) => s.is_custom).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Top Action Header */}
      <div className="demo-card">
        <div className="demo-card-header">
          <div>
            <h3>
              <Sparkles size={18} color="#1769C2" /> AI KPI Recommendations &amp; Deterministic 100-Pt Scoring
            </h3>
            <p className="demo-subtitle">
              Scores calculated deterministically (Relevance 25% · Availability 20% · Analytical Value 20% · Suitability 15% · Comparison 10% · Reliability 10%). Actual KPI values computed strictly on the 20 actual records.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <span className={`source-badge ${generationSource === 'gemini' ? 'gemini' : 'fallback'}`}>
              {generationSource === 'gemini' ? 'Gemini Interpreted' : 'Metadata Engine'}
            </span>
            <span className="dim-chip">LLM Rows Sent: {llmIsolation?.data_rows_sent_to_llm ?? 0}</span>
            <button type="button" className="btn-toggle" onClick={onOpenCustomModal}>
              <Plus size={15} /> + Create Custom KPI
            </button>
          </div>
        </div>

        {/* Scored Recommendations Table/Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '10px' }}>
          {scoredKpis.map((item, idx) => {
            const k = item.kpi;
            const isSel = selectedIds.has(k.kpi_id);
            const sb = item.score_breakdown;
            return (
              <div
                key={k.kpi_id}
                style={{
                  border: `1px solid ${isSel ? '#1769C2' : '#D8E5F1'}`,
                  borderLeft: `4px solid ${isSel ? '#1769C2' : '#94A3B8'}`,
                  background: isSel ? '#F4F8FD' : '#FFFFFF',
                  borderRadius: '4px',
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => onToggleSelect(k.kpi_id)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      border: 'none',
                      background: 'transparent',
                      padding: 0,
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontWeight: 700,
                      color: '#163A5F',
                      fontSize: '0.88rem',
                    }}
                  >
                    {isSel ? <CheckSquare size={16} color="#1769C2" /> : <Square size={16} color="#94A3B8" />}
                    <span>{k.kpi_name}</span>
                  </button>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                    <span
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: '999px',
                        background: item.priority === 'High' ? '#DCFCE7' : '#EAF3FA',
                        color: item.priority === 'High' ? '#13865C' : '#1769C2',
                      }}
                    >
                      {item.score}/100 • {item.priority}
                    </span>
                    {item.is_custom && <span className="dim-chip">Custom</span>}
                    {item.is_edited && !item.is_custom && <span className="dim-chip">Edited</span>}
                  </div>
                </div>

                <div style={{ fontSize: '0.76rem', color: '#475569' }}>{k.business_explanation}</div>

                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', fontSize: '0.7rem', color: '#20364D' }}>
                  <span className="code-pill">{k.source_measure} ({k.aggregation})</span>
                  {k.formula && <span className="code-pill">{k.formula}</span>}
                  <span className="dim-chip">Actual: <strong>{formatActualVal(item.actual_value, k.format_hint, item.decimal_precision)}</strong></span>
                  <span className="dim-chip">Conf: {Math.round((item.confidence || 0) * 100)}%</span>
                </div>

                {sb && (
                  <div style={{ fontSize: '0.67rem', color: '#657C93' }}>
                    Rel {sb.business_relevance}/25 · Avail {sb.data_availability_quality}/20 · Analyt {sb.analytical_value}/20 · Suit {sb.measure_dimension_suitability}/15 · Comp {sb.comparison_feasibility}/10 · Trust {sb.data_reliability}/10
                  </div>
                )}

                {item.missing_dependencies?.length > 0 && (
                  <div style={{ fontSize: '0.7rem', color: '#D04452' }}>
                    Dependencies: {item.missing_dependencies.join('; ')}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '4px', marginTop: '2px' }}>
                  <button type="button" className="sac-topn-btn" onClick={() => onEditKpi(item)} title="Edit KPI">
                    <Pencil size={11} /> Edit
                  </button>
                  <button type="button" className="sac-topn-btn" onClick={() => onDuplicateKpi(item)} title="Duplicate KPI">
                    <Copy size={11} />
                  </button>
                  <button type="button" className="sac-topn-btn" onClick={() => onMoveKpi(idx, -1)} disabled={idx === 0} title="Move Up">
                    <ArrowUp size={11} />
                  </button>
                  <button type="button" className="sac-topn-btn" onClick={() => onMoveKpi(idx, 1)} disabled={idx === scoredKpis.length - 1} title="Move Down">
                    <ArrowDown size={11} />
                  </button>
                  {item.is_custom && (
                    <button type="button" className="sac-topn-btn" onClick={() => onDeleteKpi(k.kpi_id)} title="Delete Custom KPI">
                      <Trash2 size={11} color="#D04452" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected Dashboard KPIs Workspace (Approved Card Design + Edit Icon) */}
      <div className="demo-card">
        <div className="demo-card-header">
          <div>
            <h3>Selected Dashboard KPIs</h3>
            <p className="demo-subtitle">
              Selected: <strong>{selectedList.length}</strong> • AI-Recommended: <strong>{aiSelectedCount}</strong> • Custom: <strong>{customSelectedCount}</strong> — Click the top-right pencil icon on any KPI card to edit.
            </p>
          </div>
          <button
            type="button"
            className="btn-generate"
            onClick={onGenerateWireframe}
            disabled={isGenerating || selectedList.length === 0}
          >
            {isGenerating ? <Loader2 size={16} className="spin" /> : <LayoutDashboard size={16} />}
            Generate Wireframe
          </button>
        </div>

        {selectedList.length === 0 ? (
          <div style={{ padding: '20px', textAlign: 'center', color: '#657C93', fontSize: '0.84rem' }}>
            Select at least one KPI above or click <strong>+ Create Custom KPI</strong> to populate your dashboard.
          </div>
        ) : (
          <KPIGrid count={Math.min(7, Math.max(1, selectedList.length))}>
            {selectedList.slice(0, 7).map((item) => {
              const k = item.kpi;
              const statusObj = (item.actual_value !== null && item.actual_comparison_value !== null)
                ? getKPIStatus(
                    {
                      direction: item.trend_direction || 'higher_is_better',
                      varianceUnit: k.format_hint === 'percent' ? 'pp' : '%',
                      decimals: 1,
                    },
                    item.actual_value,
                    item.actual_comparison_value,
                  )
                : null;
              return (
                <KPICard
                  key={k.kpi_id}
                  title={k.kpi_name}
                  value={formatActualVal(item.actual_value, k.format_hint, item.decimal_precision)}
                  unit={k.format_hint === 'percent' ? '%' : (k.unit && k.unit.length <= 6 ? k.unit : '')}
                  comparison={item.supporting_text || item.comparison_logic || '20 actual records'}
                  status={statusObj}
                  onEdit={() => onEditKpi(item)}
                />
              );
            })}
          </KPIGrid>
        )}
      </div>
    </div>
  );
};

export default KPIBuilderWorkspace;
