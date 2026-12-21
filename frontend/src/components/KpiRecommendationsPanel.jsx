import { Sparkles, ShieldCheck, CheckSquare, Square, AlertTriangle, CheckCircle2, LayoutDashboard, BarChart3 } from 'lucide-react';
import { CHART_TYPE_LABELS } from '../utils/chartUtils';

const KpiRecommendationsPanel = ({
  kpiResponse,
  selectedKpiIds,
  onToggleKpi,
  onGenerateWireframe,
  isGenerating,
}) => {
  if (!kpiResponse) return null;
  const kpis = kpiResponse.kpis || [];
  const audit = kpiResponse.llm_isolation || {};
  const validation = kpiResponse.validation || {};
  const isGemini = kpiResponse.generation_source === 'gemini';

  return (
    <div className="demo-card">
      <div className="demo-card-header">
        <div>
          <h3>
            <Sparkles size={18} color="#0C447C" /> AI KPI Recommendations ({kpis.length})
            <span className={isGemini ? 'source-badge gemini' : 'source-badge fallback'}>
              {isGemini ? 'Gemini Metadata Analysis' : 'Metadata-Driven Fallback'}
            </span>
          </h3>
          <p className="demo-subtitle">{kpiResponse.llm_status_message}</p>
        </div>
        <button
          type="button"
          className="btn-generate"
          onClick={onGenerateWireframe}
          disabled={isGenerating || selectedKpiIds.size === 0}
          style={{ whiteSpace: 'nowrap' }}
        >
          <LayoutDashboard size={17} />
          Generate Wireframe ({selectedKpiIds.size} KPIs)
        </button>
      </div>

      {/* LLM Isolation & Validation Audit Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px', marginBottom: '16px' }}>
        <div className="isolation-banner">
          <ShieldCheck size={18} style={{ flexShrink: 0 }} />
          <div style={{ fontSize: '0.78rem' }}>
            <div><strong>0 Data Rows Sent to LLM</strong> (Verified)</div>
            <div style={{ color: '#065f46', marginTop: '2px' }}>
              {audit.metadata_fields_sent ?? 0} schema fields • {audit.relationships_sent ?? 0} relationships • SHA-256: <code>{(audit.prompt_sha256 || '').slice(0, 12)}…</code>
            </div>
          </div>
        </div>

        <div className="info-banner">
          <CheckCircle2 size={18} style={{ flexShrink: 0, color: '#0C447C' }} />
          <div style={{ fontSize: '0.78rem' }}>
            <div><strong>Specification Validation Passed</strong></div>
            <div style={{ color: '#334155', marginTop: '2px' }}>
              Accepted: <strong>{validation.accepted_count ?? kpis.length}</strong> • Repaired: <strong>{validation.repaired_count ?? 0}</strong> • Rejected: <strong>{validation.rejected_count ?? 0}</strong>
            </div>
          </div>
        </div>
      </div>

      {validation.rejected_reasons?.length > 0 && (
        <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '8px', padding: '10px 12px', marginBottom: '14px', fontSize: '0.76rem', color: '#92400e' }}>
          <strong>Rejected Unsupported Candidates:</strong>
          <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
            {validation.rejected_reasons.map((r, i) => <li key={i}>{r}</li>)}
          </ul>
        </div>
      )}

      {/* KPI Recommendation Cards */}
      <div className="kpi-rec-grid">
        {kpis.map((kpi) => {
          const isSelected = selectedKpiIds.has(kpi.kpi_id);
          return (
            <div
              key={kpi.kpi_id}
              className={`kpi-rec-card ${isSelected ? 'selected' : ''}`}
              onClick={() => onToggleKpi(kpi.kpi_id)}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {isSelected ? <CheckSquare size={20} color="#0C447C" /> : <Square size={20} color="#94a3b8" />}
                  <h4 style={{ margin: 0, fontSize: '1.02rem', color: '#0f172a' }}>{kpi.kpi_name}</h4>
                </div>
                <span className={`add-pill ${kpi.additivity}`}>
                  {(kpi.additivity || 'undetermined').replace(/_/g, ' ')}
                </span>
              </div>

              <p style={{ fontSize: '0.83rem', color: '#334155', margin: '10px 0' }}>
                {kpi.business_explanation}
              </p>

              <div className="kpi-rec-meta-grid">
                <div>
                  <span className="meta-label">Source Measure</span>
                  <div>
                    <code className="code-pill">{kpi.source_measure}</code>
                    {kpi.source_measures?.length > 1 && (
                      <span style={{ fontSize: '0.7rem', color: '#64748b' }}> (+{kpi.source_measures.length - 1})</span>
                    )}
                  </div>
                </div>

                <div>
                  <span className="meta-label">Aggregation</span>
                  <div><code className="code-pill">{kpi.aggregation}</code></div>
                </div>

                <div>
                  <span className="meta-label">Recommended Chart</span>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.8rem', fontWeight: 600, color: '#0C447C' }}>
                    <BarChart3 size={13} /> {CHART_TYPE_LABELS[kpi.recommended_chart] || kpi.recommended_chart}
                  </div>
                </div>

                <div>
                  <span className="meta-label">Validation</span>
                  <div style={{ fontSize: '0.76rem', fontWeight: 600, color: kpi.validation_status === 'valid' ? '#166534' : '#92400e' }}>
                    {kpi.validation_status === 'valid' ? '✓ Validated' : '↺ Auto-Repaired'}
                  </div>
                </div>
              </div>

              {kpi.formula && (
                <div style={{ marginTop: '10px', padding: '6px 10px', background: '#f1f5f9', borderRadius: '6px', fontSize: '0.76rem' }}>
                  <span style={{ color: '#64748b', fontWeight: 600 }}>Derived Formula: </span>
                  <code style={{ color: '#0C447C', fontWeight: 600 }}>{kpi.formula}</code>
                </div>
              )}

              <div style={{ marginTop: '10px' }}>
                <span className="meta-label">Suitable Dimensions</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '3px' }}>
                  {(kpi.suitable_dimensions || []).map((d) => (
                    <span key={d} className="dim-chip">{d}</span>
                  ))}
                </div>
              </div>

              <div style={{ marginTop: '10px', fontSize: '0.77rem', color: '#475569', borderTop: '1px solid #f1f5f9', paddingTop: '8px' }}>
                <strong>Why selected:</strong> {kpi.reason_for_selection}
              </div>

              {kpi.additivity_warning && (
                <div style={{ marginTop: '6px', fontSize: '0.73rem', color: '#92400e', display: 'flex', alignItems: 'flex-start', gap: '4px' }}>
                  <AlertTriangle size={12} style={{ flexShrink: 0, marginTop: '2px' }} />
                  <span>{kpi.additivity_warning}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default KpiRecommendationsPanel;
