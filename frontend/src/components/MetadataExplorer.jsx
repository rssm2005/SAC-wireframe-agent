import { useState } from 'react';
import { Database, Layers, Link2, CheckCircle2, AlertTriangle, EyeOff, Info } from 'lucide-react';

const ROLE_COLORS = {
  measure: { bg: '#dbeafe', fg: '#1e40af', label: 'Measure' },
  dimension: { bg: '#dcfce7', fg: '#166534', label: 'Dimension' },
  time: { bg: '#fef3c7', fg: '#92400e', label: 'Time' },
  hierarchy: { bg: '#f3e8ff', fg: '#6b21a8', label: 'Hierarchy' },
};

const ADDITIVITY_COLORS = {
  additive: { bg: '#dcfce7', fg: '#166534', label: 'Additive' },
  semi_additive: { bg: '#e0f2fe', fg: '#075985', label: 'Semi-Additive' },
  non_additive: { bg: '#fef3c7', fg: '#92400e', label: 'Non-Additive' },
  undetermined: { bg: '#f1f5f9', fg: '#475569', label: 'Undetermined' },
};

const Badge = ({ bg, fg, children }) => (
  <span style={{
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    padding: '2px 8px',
    borderRadius: '999px',
    fontSize: '0.72rem',
    fontWeight: 600,
    backgroundColor: bg,
    color: fg,
    whiteSpace: 'nowrap',
  }}>
    {children}
  </span>
);

const MetadataExplorer = ({ mode = 'extracted', extractedMetadata, classifiedModel }) => {
  const [roleFilter, setRoleFilter] = useState('all');
  const [search, setSearch] = useState('');

  if (mode === 'extracted') {
    if (!extractedMetadata) return null;
    const fields = (extractedMetadata.fields || []).filter((f) => {
      const q = search.toLowerCase();
      return !q || f.technical_name.toLowerCase().includes(q) || (f.label || '').toLowerCase().includes(q) || (f.description || '').toLowerCase().includes(q);
    });

    return (
      <div className="demo-card">
        <div className="demo-card-header">
          <div>
            <h3><Database size={18} /> Extracted Model Metadata — {extractedMetadata.display_name}</h3>
            <p className="demo-subtitle">
              Source: <code>{extractedMetadata.source_type}</code> • Entity: <code>{extractedMetadata.entity_name}</code> • OData v{extractedMetadata.odata_version || '4.0'} • Space: <code>{extractedMetadata.space_id}</code>
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Badge bg="#eff6ff" fg="#1d4ed8">{extractedMetadata.fields?.length || 0} Fields</Badge>
            <Badge bg="#ecfdf5" fg="#047857">{extractedMetadata.relationships?.length || 0} Relationships</Badge>
          </div>
        </div>

        <div style={{ marginBottom: '12px' }}>
          <input
            type="text"
            className="demo-search"
            placeholder="Filter extracted fields by technical name, label, or description..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="demo-table-wrap">
          <table className="demo-table">
            <thead>
              <tr>
                <th>Field Name</th>
                <th>Label & Description</th>
                <th>Type</th>
                <th>Aggregation</th>
                <th>Unit / Currency</th>
                <th>Semantic Annotations</th>
              </tr>
            </thead>
            <tbody>
              {fields.map((f) => {
                const annEntries = Object.entries(f.annotations || {}).filter(
                  ([k]) => !['Common.Label', 'Common.QuickInfo', 'Core.Description'].includes(k)
                );
                return (
                  <tr key={f.technical_name} style={f.is_hidden ? { opacity: 0.65, backgroundColor: '#f8fafc' } : undefined}>
                    <td>
                      <code className="code-pill">{f.technical_name}</code>
                      <div style={{ display: 'flex', gap: '4px', marginTop: '4px', flexWrap: 'wrap' }}>
                        {f.is_key && <Badge bg="#e2e8f0" fg="#334155">KEY</Badge>}
                        {f.is_hidden && <Badge bg="#fee2e2" fg="#991b1b"><EyeOff size={10} /> Hidden</Badge>}
                        {f.source_relationship && <Badge bg="#ede9fe" fg="#5b21b6"><Link2 size={10} /> {f.source_relationship}</Badge>}
                      </div>
                    </td>
                    <td style={{ maxWidth: '280px' }}>
                      <div style={{ fontWeight: 600, color: '#0f172a' }}>{f.label}</div>
                      {f.description && <div style={{ fontSize: '0.76rem', color: '#64748b', marginTop: '2px' }}>{f.description}</div>}
                    </td>
                    <td>
                      <span style={{ fontFamily: 'monospace', fontSize: '0.78rem', color: '#334155' }}>
                        {f.edm_type || f.data_type}
                      </span>
                    </td>
                    <td>
                      {f.aggregation ? (
                        <Badge bg="#f1f5f9" fg="#0f172a">{f.aggregation}</Badge>
                      ) : (
                        <span style={{ color: '#94a3b8', fontSize: '0.78rem' }}>—</span>
                      )}
                    </td>
                    <td style={{ fontSize: '0.78rem', color: '#334155' }}>
                      {f.currency_field && <div>ISO Currency: <code>{f.currency_field}</code></div>}
                      {f.unit_field && <div>Unit Field: <code>{f.unit_field}</code></div>}
                      {f.unit && <div>Unit: <code>{f.unit}</code></div>}
                      {!f.currency_field && !f.unit_field && !f.unit && <span style={{ color: '#94a3b8' }}>—</span>}
                    </td>
                    <td style={{ maxWidth: '300px' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                        {annEntries.slice(0, 6).map(([k, v]) => (
                          <span key={k} className="ann-chip" title={`${k}=${String(v)}`}>
                            {k}: <strong>{String(v)}</strong>
                          </span>
                        ))}
                        {annEntries.length > 6 && (
                          <span className="ann-chip">+{annEntries.length - 6} more</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Relationships Section */}
        {extractedMetadata.relationships && extractedMetadata.relationships.length > 0 && (
          <div style={{ marginTop: '20px' }}>
            <h4 style={{ fontSize: '0.9rem', fontWeight: 600, color: '#0f172a', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Link2 size={16} color="#0C447C" /> Extracted Entity Relationships ({extractedMetadata.relationships.length})
            </h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '10px' }}>
              {extractedMetadata.relationships.map((r) => (
                <div key={r.name} className="rel-card">
                  <div style={{ fontWeight: 600, fontSize: '0.84rem', color: '#0C447C' }}>{r.name}</div>
                  <div style={{ fontSize: '0.78rem', color: '#334155', marginTop: '4px', fontFamily: 'monospace' }}>
                    {r.source_field} <span style={{ color: '#64748b' }}>({r.cardinality})</span> → {r.target_entity}.{r.target_field}
                  </div>
                  {r.description && <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '3px' }}>{r.description}</div>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---- CLASSIFIED VIEW ----
  if (!classifiedModel) return null;
  const summary = classifiedModel.summary || {};
  const fields = (classifiedModel.fields || []).filter((f) => {
    if (roleFilter === 'kpi_suitable' && !f.kpi_suitable) return false;
    if (roleFilter !== 'all' && roleFilter !== 'kpi_suitable' && f.role !== roleFilter) return false;
    const q = search.toLowerCase();
    return !q || f.technical_name.toLowerCase().includes(q) || (f.label || '').toLowerCase().includes(q) || (f.dimension_category || '').toLowerCase().includes(q);
  });

  return (
    <div className="demo-card">
      <div className="demo-card-header">
        <div>
          <h3><Layers size={18} /> Automatic Metadata-Driven Classification</h3>
          <p className="demo-subtitle">
            Every field was independently classified using semantic annotations, data types, aggregation metadata, unit/currency references, and relationships — without hardcoded KPI or field lists.
          </p>
        </div>
      </div>

      {/* Summary Metrics Strip */}
      <div className="summary-strip">
        <div className="summary-stat">
          <div className="stat-val" style={{ color: '#1e40af' }}>{summary.measure_count ?? 0}</div>
          <div className="stat-lbl">Measures Discovered</div>
        </div>
        <div className="summary-stat">
          <div className="stat-val" style={{ color: '#0F6E56' }}>{summary.kpi_suitable_measure_count ?? 0}</div>
          <div className="stat-lbl">KPI-Suitable Measures</div>
        </div>
        <div className="summary-stat">
          <div className="stat-val" style={{ color: '#166534' }}>{summary.dimension_count ?? 0}</div>
          <div className="stat-lbl">Dimensions Discovered</div>
        </div>
        <div className="summary-stat">
          <div className="stat-val" style={{ color: '#92400e' }}>{summary.time_dimension_count ?? 0}</div>
          <div className="stat-lbl">Time Dimensions</div>
        </div>
        <div className="summary-stat">
          <div className="stat-val" style={{ color: '#075985' }}>{summary.additivity_breakdown?.additive ?? 0} / {summary.additivity_breakdown?.semi_additive ?? 0} / {summary.additivity_breakdown?.non_additive ?? 0}</div>
          <div className="stat-lbl">Add / Semi / Non-Add</div>
        </div>
      </div>

      {/* Classification Notes */}
      {classifiedModel.classification_notes?.length > 0 && (
        <div className="info-banner" style={{ marginBottom: '14px' }}>
          <Info size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            {classifiedModel.classification_notes.map((n, i) => (
              <div key={i} style={{ fontSize: '0.8rem' }}>{n}</div>
            ))}
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap' }}>
        <input
          type="text"
          className="demo-search"
          style={{ maxWidth: '340px' }}
          placeholder="Search classified fields or categories..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {[
          { id: 'all', label: `All (${classifiedModel.fields.length})` },
          { id: 'measure', label: `Measures (${summary.measure_count})` },
          { id: 'kpi_suitable', label: `KPI-Suitable (${summary.kpi_suitable_measure_count})` },
          { id: 'time', label: `Time (${summary.time_dimension_count})` },
          { id: 'dimension', label: `Dimensions (${summary.dimension_count - summary.time_dimension_count})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`filter-pill ${roleFilter === tab.id ? 'active' : ''}`}
            onClick={() => setRoleFilter(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="demo-table-wrap">
        <table className="demo-table">
          <thead>
            <tr>
              <th>Field</th>
              <th>Role</th>
              <th>Additivity / Category</th>
              <th>Semantic Type</th>
              <th>KPI Suitability</th>
              <th>Classification Evidence</th>
            </tr>
          </thead>
          <tbody>
            {fields.map((f) => {
              const rStyle = ROLE_COLORS[f.role] || ROLE_COLORS.dimension;
              const aStyle = f.additivity ? (ADDITIVITY_COLORS[f.additivity] || ADDITIVITY_COLORS.undetermined) : null;
              return (
                <tr key={f.technical_name} style={f.is_hidden ? { opacity: 0.65, backgroundColor: '#f8fafc' } : undefined}>
                  <td>
                    <div style={{ fontWeight: 600, color: '#0f172a' }}>{f.label}</div>
                    <code className="code-pill">{f.technical_name}</code>
                  </td>
                  <td>
                    <Badge bg={rStyle.bg} fg={rStyle.fg}>{rStyle.label}</Badge>
                    <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: '3px' }}>
                      {(f.role_confidence * 100).toFixed(0)}% conf.
                    </div>
                  </td>
                  <td>
                    {aStyle ? (
                      <Badge bg={aStyle.bg} fg={aStyle.fg}>{aStyle.label}</Badge>
                    ) : (
                      <Badge bg="#f1f5f9" fg="#334155">
                        {(f.dimension_category || 'other').replace(/_/g, ' ').toUpperCase()}
                      </Badge>
                    )}
                    {f.aggregation && (
                      <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: '3px' }}>
                        Agg: <code>{f.aggregation}</code>
                      </div>
                    )}
                  </td>
                  <td>
                    <span style={{ fontSize: '0.8rem', color: '#334155', textTransform: 'capitalize' }}>
                      {f.semantic_type || '—'}
                    </span>
                    {f.unit && <span style={{ fontSize: '0.74rem', color: '#64748b' }}> ({f.unit})</span>}
                  </td>
                  <td style={{ maxWidth: '220px' }}>
                    {f.role === 'measure' ? (
                      f.kpi_suitable ? (
                        <div>
                          <Badge bg="#dcfce7" fg="#166534">
                            <CheckCircle2 size={11} /> Suitable ({Math.round(f.kpi_suitability_score * 100)}%)
                          </Badge>
                          {f.kpi_caveats?.length > 0 && (
                            <div style={{ fontSize: '0.7rem', color: '#92400e', marginTop: '4px', display: 'flex', gap: '3px' }}>
                              <AlertTriangle size={11} style={{ flexShrink: 0, marginTop: '2px' }} />
                              <span>{f.kpi_caveats[0]}</span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <Badge bg="#fee2e2" fg="#991b1b">
                          <EyeOff size={11} /> Excluded
                        </Badge>
                      )
                    ) : (
                      <span style={{ color: '#94a3b8', fontSize: '0.76rem' }}>Slice dimension</span>
                    )}
                  </td>
                  <td style={{ maxWidth: '300px' }}>
                    <ul style={{ margin: 0, paddingLeft: '16px', fontSize: '0.74rem', color: '#475569' }}>
                      {(f.evidence || []).slice(0, 3).map((ev, i) => (
                        <li key={i}>{ev}</li>
                      ))}
                    </ul>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default MetadataExplorer;
