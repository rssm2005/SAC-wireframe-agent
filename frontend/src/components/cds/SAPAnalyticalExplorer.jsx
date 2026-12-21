import { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import {
  Database,
  RefreshCw,
  Search,
  Copy,
  Download,
  FileCode2,
  Play,
  ChevronDown,
  ChevronRight,
  AlertCircle,
  Check,
  Table as TableIcon,
} from 'lucide-react';

const SAPAnalyticalExplorer = ({ apiBase = '' }) => {
  const [models, setModels] = useState([]);
  const [cacheStatus, setCacheStatus] = useState(null);
  const [serviceRoot, setServiceRoot] = useState('');
  const [modelInput, setModelInput] = useState('');
  const [loadingModels, setLoadingModels] = useState(false);

  const [metadata, setMetadata] = useState(null);
  const [loadingMetadata, setLoadingMetadata] = useState(false);
  const [metaError, setMetaError] = useState(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [showRawAnnotations, setShowRawAnnotations] = useState(false);

  const [rawXmlModal, setRawXmlModal] = useState(false);
  const [rawXml, setRawXml] = useState('');
  const [loadingRawXml, setLoadingRawXml] = useState(false);

  // Sample Data state
  const [paramValues, setParamValues] = useState({});
  const [reqFilterValues, setReqFilterValues] = useState({});
  const [selectedCols, setSelectedCols] = useState([]);
  const [allFieldsSelected, setAllFieldsSelected] = useState(false);
  const [customFilter, setCustomFilter] = useState('');

  const [dataResult, setDataResult] = useState(null);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState(null);

  const fetchModels = async (refresh = false) => {
    setLoadingModels(true);
    setMetaError(null);
    try {
      const res = await axios.get(`${apiBase}/api/models`, { params: { refresh } });
      const list = res.data?.models || [];
      setModels(list);
      setCacheStatus(res.data?.cache || null);
      setServiceRoot(res.data?.service_root || '');
      if (!modelInput && list.length > 0) {
        setModelInput(list[0].name);
      }
    } catch (err) {
      const payload = err.response?.data;
      setMetaError({
        detail: payload?.detail || err.message,
        url: payload?.url || '',
        closeMatches: payload?.close_matches || [],
      });
    } finally {
      setLoadingModels(false);
    }
  };

  useEffect(() => {
    fetchModels(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase]);

  const allProperties = useMemo(() => {
    if (!metadata) return [];
    return [
      ...(metadata.dimensions || []),
      ...(metadata.measures || []),
      ...(metadata.other_properties || []),
    ];
  }, [metadata]);

  const labelByField = useMemo(() => {
    const map = {};
    allProperties.forEach((p) => {
      map[p.name] = p.sap_label || p.name;
    });
    return map;
  }, [allProperties]);

  const computeDefaultSelect = (meta) => {
    if (!meta) return [];
    const dims = (meta.dimensions || []).slice(0, 3).map((d) => d.name);
    const measObjs = (meta.measures || []).slice(0, 3);
    const meas = measObjs.map((m) => m.name);
    const units = measObjs.map((m) => m.sap_unit).filter(Boolean);
    return Array.from(new Set([...dims, ...meas, ...units]));
  };

  const handleGetMetadata = async (refresh = false) => {
    const target = modelInput.trim();
    if (!target) return;
    setLoadingMetadata(true);
    setMetaError(null);
    setDataResult(null);
    setDataError(null);
    try {
      if (refresh) {
        await fetchModels(true);
      }
      const res = await axios.get(`${apiBase}/api/metadata/${encodeURIComponent(target)}`, {
        params: { refresh },
      });
      const meta = res.data;
      setMetadata(meta);
      setParamValues({});
      setReqFilterValues({});
      setCustomFilter('');
      setAllFieldsSelected(false);
      setSelectedCols(computeDefaultSelect(meta));
    } catch (err) {
      const payload = err.response?.data;
      setMetadata(null);
      setMetaError({
        detail: payload?.detail || err.message,
        url: payload?.url || '',
        closeMatches: payload?.close_matches || [],
      });
    } finally {
      setLoadingMetadata(false);
    }
  };

  const handleCopyJson = async () => {
    if (!metadata) return;
    await navigator.clipboard.writeText(JSON.stringify(metadata, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1800);
  };

  const handleDownloadJson = () => {
    if (!metadata) return;
    const blob = new Blob([JSON.stringify(metadata, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${metadata.model_name}_metadata.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleViewRawXml = async () => {
    setRawXmlModal(true);
    setLoadingRawXml(true);
    try {
      const res = await axios.get(`${apiBase}/api/raw-metadata`, { responseType: 'text' });
      setRawXml(typeof res.data === 'string' ? res.data : JSON.stringify(res.data, null, 2));
    } catch (err) {
      const payload = err.response?.data;
      setRawXml(`Error loading raw $metadata: ${payload?.detail || err.message}`);
    } finally {
      setLoadingRawXml(false);
    }
  };

  const handleFetchSampleData = async () => {
    if (!metadata) return;
    setLoadingData(true);
    setDataError(null);
    try {
      const queryParams = { top: 20 };
      if (!allFieldsSelected && selectedCols.length > 0) {
        queryParams.select = selectedCols.join(',');
      } else if (allFieldsSelected && allProperties.length > 0) {
        queryParams.select = allProperties.map((p) => p.name).join(',');
      }
      if (customFilter.trim()) {
        queryParams.filter = customFilter.trim();
      }
      if (metadata.parameters?.length > 0) {
        queryParams.params = JSON.stringify(paramValues);
      }
      if (metadata.required_filters?.length > 0) {
        queryParams.req_filters = JSON.stringify(reqFilterValues);
      }

      const res = await axios.get(`${apiBase}/api/data/${encodeURIComponent(metadata.model_name)}`, {
        params: queryParams,
      });
      setDataResult(res.data);
    } catch (err) {
      const payload = err.response?.data;
      setDataError({
        detail: payload?.detail || err.message,
        url: payload?.url || '',
      });
    } finally {
      setLoadingData(false);
    }
  };

  const handleDownloadCsv = () => {
    if (!dataResult?.rows?.length) return;
    const cols = Object.keys(dataResult.rows[0]);
    const escapeCsv = (v) => {
      const s = v == null ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = cols.map((c) => escapeCsv(labelByField[c] || c)).join(',');
    const body = dataResult.rows.map((r) => cols.map((c) => escapeCsv(r[c])).join(',')).join('\n');
    const blob = new Blob([`${header}\n${body}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${dataResult.model_name}_sample.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderPropertyTable = (title, propsList) => (
    <div className="demo-card" style={{ marginBottom: '12px' }}>
      <h4 style={{ margin: '0 0 8px 0', color: '#163A5F' }}>
        {title} ({propsList.length})
      </h4>
      {propsList.length === 0 ? (
        <p style={{ margin: 0, fontSize: '0.82rem', color: '#64748b' }}>None</p>
      ) : (
        <div className="demo-table-wrap">
          <table className="demo-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Label (sap:label)</th>
                <th>Type</th>
                <th>Key</th>
                <th>Unit / Text</th>
                <th>Flags</th>
              </tr>
            </thead>
            <tbody>
              {propsList.map((p) => (
                <tr key={p.name}>
                  <td><code>{p.name}</code></td>
                  <td>{p.sap_label || '-'}</td>
                  <td><code>{p.type}</code>{p.max_length ? `(${p.max_length})` : ''}</td>
                  <td>{p.is_key ? 'Yes' : 'No'}</td>
                  <td>{[p.sap_unit && `unit:${p.sap_unit}`, p.sap_text && `text:${p.sap_text}`].filter(Boolean).join(', ') || '-'}</td>
                  <td>
                    {[
                      p.sap_aggregation_role,
                      p.sap_required_in_filter && `req-filter(${p.sap_filter_restriction || 'single-value'})`,
                      p.sap_parameter && `param:${p.sap_parameter}`,
                    ].filter(Boolean).join(' | ') || '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  const dataColumns = useMemo(() => {
    if (!dataResult?.rows?.length) return [];
    return Object.keys(dataResult.rows[0]);
  }, [dataResult]);

  return (
    <div className="dashboard-pane" style={{ padding: '1.25rem 1.75rem', overflowY: 'auto' }}>
      {/* Top Control Card */}
      <div className="demo-card" style={{ marginBottom: '14px' }}>
        <div className="demo-card-header">
          <div>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Database size={18} color="#1769C2" /> SAP Analytical Model Metadata &amp; Sample Data
            </h3>
            <p className="demo-subtitle">
              Live SAP S/4HANA CDS OData V2 connection {serviceRoot ? `(${serviceRoot})` : ''}
              {cacheStatus ? ` • $metadata cache: ${cacheStatus.cached ? `hit (${cacheStatus.age_seconds}s / ${cacheStatus.ttl_seconds}s)` : 'miss'}` : ''}
            </p>
          </div>
          <button type="button" className="btn-toggle" onClick={handleViewRawXml}>
            <FileCode2 size={15} /> View raw $metadata XML
          </button>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ flex: '1 1 320px', position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }} />
            <input
              type="text"
              list="sap-cds-models-list"
              className="demo-search"
              style={{ width: '100%', paddingLeft: '32px' }}
              placeholder={loadingModels ? 'Loading EntitySets from $metadata...' : 'Enter or select EntitySet (e.g. ZC_SALES_QUERY)'}
              value={modelInput}
              onChange={(e) => setModelInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleGetMetadata(false)}
            />
            <datalist id="sap-cds-models-list">
              {models.map((m) => (
                <option key={m.name} value={m.name}>
                  {m.sap_label ? `${m.name} — ${m.sap_label}` : m.name}
                </option>
              ))}
            </datalist>
          </div>

          <button
            type="button"
            className="btn-generate"
            onClick={() => handleGetMetadata(false)}
            disabled={loadingMetadata || !modelInput.trim()}
          >
            {loadingMetadata ? 'Loading...' : 'Get Metadata'}
          </button>

          <button
            type="button"
            className="btn-toggle"
            onClick={() => handleGetMetadata(true)}
            disabled={loadingMetadata || loadingModels}
          >
            <RefreshCw size={15} /> Refresh $metadata
          </button>
        </div>

        {metaError && (
          <div className="error-banner" style={{ marginTop: '12px', flexDirection: 'column', alignItems: 'flex-start', gap: '6px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <AlertCircle size={16} />
              <strong>{metaError.detail}</strong>
            </div>
            {metaError.url && (
              <div style={{ fontSize: '0.78rem', wordBreak: 'break-all' }}>
                URL: <code>{metaError.url}</code>
              </div>
            )}
            {metaError.closeMatches?.length > 0 && (
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', fontSize: '0.8rem' }}>
                <span>Close matches:</span>
                {metaError.closeMatches.map((cm) => (
                  <button
                    key={cm}
                    type="button"
                    className="sac-topn-btn"
                    onClick={() => setModelInput(cm)}
                  >
                    {cm}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Parsed Metadata View */}
      {metadata && (
        <>
          <div className="demo-card" style={{ marginBottom: '12px' }}>
            <div className="demo-card-header">
              <div>
                <h3 style={{ margin: 0, color: '#0f172a' }}>
                  {metadata.sap_label} <code className="code-pill">{metadata.model_name}</code>
                </h3>
                <p className="demo-subtitle" style={{ marginTop: '4px' }}>
                  EntityType: <code>{metadata.entity_type}</code> • Semantics: <code>{metadata.sap_semantics || 'none'}</code>
                  {metadata.is_aggregate && ' • Aggregate'}
                  {metadata.is_parameterized && ` • Parameterized (${metadata.parameter_entity_set})`}
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button type="button" className="btn-toggle" onClick={handleCopyJson}>
                  {copiedJson ? <Check size={14} /> : <Copy size={14} />}
                  {copiedJson ? 'Copied JSON' : 'Copy JSON'}
                </button>
                <button type="button" className="btn-toggle" onClick={handleDownloadJson}>
                  <Download size={14} /> Download JSON
                </button>
              </div>
            </div>
          </div>

          {/* CDS Query Parameters */}
          {metadata.parameters?.length > 0 && (
            <div className="demo-card" style={{ marginBottom: '12px' }}>
              <h4 style={{ margin: '0 0 8px 0', color: '#163A5F' }}>
                CDS Query Parameters ({metadata.parameters.length})
              </h4>
              <div className="demo-table-wrap">
                <table className="demo-table">
                  <thead>
                    <tr>
                      <th>Parameter</th>
                      <th>Label</th>
                      <th>Type</th>
                      <th>Mandatory</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metadata.parameters.map((p) => (
                      <tr key={p.name}>
                        <td><code>{p.name}</code></td>
                        <td>{p.label}</td>
                        <td><code>{p.type}</code></td>
                        <td>{p.mandatory ? 'Yes' : 'No'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {renderPropertyTable('Dimensions', metadata.dimensions || [])}
          {renderPropertyTable('Measures', metadata.measures || [])}
          {renderPropertyTable('Other Properties', metadata.other_properties || [])}

          {/* Navigation Properties & Associations */}
          <div className="demo-card" style={{ marginBottom: '12px' }}>
            <h4 style={{ margin: '0 0 8px 0', color: '#163A5F' }}>
              Navigation Properties &amp; Associations ({metadata.navigation_properties?.length || 0})
            </h4>
            {!metadata.navigation_properties?.length ? (
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#64748b' }}>None</p>
            ) : (
              <div className="demo-table-wrap">
                <table className="demo-table">
                  <thead>
                    <tr>
                      <th>Navigation Property</th>
                      <th>Relationship</th>
                      <th>Target EntitySet</th>
                      <th>From → To Role</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metadata.navigation_properties.map((n) => (
                      <tr key={n.name}>
                        <td><code>{n.name}</code></td>
                        <td><code>{n.relationship}</code></td>
                        <td><code>{n.target_entity_set || '-'}</code></td>
                        <td>{n.from_role} → {n.to_role}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Collapsible Raw Annotations */}
          <div className="demo-card" style={{ marginBottom: '14px' }}>
            <button
              type="button"
              onClick={() => setShowRawAnnotations((v) => !v)}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'none', fontWeight: 600, color: '#163A5F' }}
            >
              {showRawAnnotations ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              Raw annotations
            </button>
            {showRawAnnotations && (
              <pre style={{ marginTop: '10px', padding: '10px', background: '#f8fafc', borderRadius: '6px', fontSize: '0.78rem', overflowX: 'auto' }}>
                {JSON.stringify(
                  {
                    model: metadata.raw_annotations,
                    properties: allProperties.reduce((acc, p) => {
                      if (p.raw_annotations && Object.keys(p.raw_annotations).length > 0) {
                        acc[p.name] = p.raw_annotations;
                      }
                      return acc;
                    }, {}),
                  },
                  null,
                  2,
                )}
              </pre>
            )}
          </div>

          {/* Sample Data Panel */}
          <div className="demo-card">
            <div className="demo-card-header">
              <div>
                <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
                  <TableIcon size={18} color="#0F6E56" /> Sample Data
                </h3>
                <p className="demo-subtitle">
                  Query top 20 rows from <code>{metadata.model_name}</code>
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="btn-generate"
                  onClick={handleFetchSampleData}
                  disabled={loadingData}
                >
                  <Play size={15} /> {loadingData ? 'Fetching...' : 'Fetch 20 rows'}
                </button>
                <button
                  type="button"
                  className="btn-toggle"
                  onClick={handleDownloadCsv}
                  disabled={!dataResult?.rows?.length}
                >
                  <Download size={15} /> Download CSV
                </button>
              </div>
            </div>

            {/* CDS Query Parameters Inputs (only when parameters.length > 0) */}
            {metadata.parameters?.length > 0 && (
              <div style={{ marginBottom: '12px' }}>
                <h4 style={{ margin: '0 0 8px 0', fontSize: '0.88rem', color: '#163A5F' }}>CDS Query Parameters</h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '10px' }}>
                  {metadata.parameters.map((p) => (
                    <label key={p.name} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.8rem' }}>
                      <span>
                        <strong>{p.label}</strong> (<code>{p.name}</code>){p.mandatory ? ' *' : ''}
                      </span>
                      <input
                        type={p.type === 'Edm.DateTime' ? 'date' : 'text'}
                        className="demo-search"
                        value={paramValues[p.name] || ''}
                        onChange={(e) => setParamValues((prev) => ({ ...prev, [p.name]: e.target.value }))}
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Required Filters Inputs */}
            {metadata.required_filters?.length > 0 && (
              <div style={{ marginBottom: '12px' }}>
                <h4 style={{ margin: '0 0 8px 0', fontSize: '0.88rem', color: '#163A5F' }}>Required Filters</h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '10px' }}>
                  {metadata.required_filters.map((rf) =>
                    rf.filter_restriction === 'interval' ? (
                      <div key={rf.name} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.8rem' }}>
                        <span><strong>{rf.label}</strong> (<code>{rf.name}</code> interval)</span>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <input
                            type={rf.type === 'Edm.DateTime' ? 'date' : 'text'}
                            placeholder="From"
                            className="demo-search"
                            style={{ width: '50%' }}
                            value={reqFilterValues[rf.name]?.from || ''}
                            onChange={(e) => setReqFilterValues((prev) => ({
                              ...prev,
                              [rf.name]: { ...(prev[rf.name] || {}), from: e.target.value },
                            }))}
                          />
                          <input
                            type={rf.type === 'Edm.DateTime' ? 'date' : 'text'}
                            placeholder="To"
                            className="demo-search"
                            style={{ width: '50%' }}
                            value={reqFilterValues[rf.name]?.to || ''}
                            onChange={(e) => setReqFilterValues((prev) => ({
                              ...prev,
                              [rf.name]: { ...(prev[rf.name] || {}), to: e.target.value },
                            }))}
                          />
                        </div>
                      </div>
                    ) : (
                      <label key={rf.name} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.8rem' }}>
                        <span><strong>{rf.label}</strong> (<code>{rf.name}</code>)</span>
                        <input
                          type={rf.type === 'Edm.DateTime' ? 'date' : 'text'}
                          className="demo-search"
                          value={reqFilterValues[rf.name] || ''}
                          onChange={(e) => setReqFilterValues((prev) => ({ ...prev, [rf.name]: e.target.value }))}
                        />
                      </label>
                    ),
                  )}
                </div>
              </div>
            )}

            {/* $select multi-select & $filter */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.82rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>$select fields</strong>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={allFieldsSelected}
                      onChange={(e) => setAllFieldsSelected(e.target.checked)}
                    />
                    All fields
                  </label>
                </div>
                <select
                  multiple
                  disabled={allFieldsSelected}
                  value={selectedCols}
                  onChange={(e) => setSelectedCols(Array.from(e.target.selectedOptions, (o) => o.value))}
                  style={{ minHeight: '110px', padding: '6px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                >
                  {allProperties.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.name}{p.sap_label ? ` (${p.sap_label})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.82rem' }}>
                <strong>Optional $filter expression</strong>
                <input
                  type="text"
                  className="demo-search"
                  placeholder="e.g. CompanyCode eq '1000'"
                  value={customFilter}
                  onChange={(e) => setCustomFilter(e.target.value)}
                />
              </label>
            </div>

            {dataError && (
              <div className="error-banner" style={{ marginBottom: '12px', flexDirection: 'column', alignItems: 'flex-start', gap: '4px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <AlertCircle size={16} />
                  <strong>{dataError.detail}</strong>
                </div>
                {dataError.url && (
                  <div style={{ fontSize: '0.78rem', wordBreak: 'break-all' }}>
                    URL: <code>{dataError.url}</code>
                  </div>
                )}
              </div>
            )}

            {dataResult && (
              <div>
                <div style={{ fontSize: '0.8rem', color: '#475569', marginBottom: '8px', wordBreak: 'break-all' }}>
                  <strong>Request URL:</strong> <code>{dataResult.url}</code>
                  {dataResult.count != null && <span> • <strong>$inlinecount total:</strong> {dataResult.count}</span>}
                  <span> • <strong>Rows returned:</strong> {dataResult.row_count}</span>
                </div>

                {dataResult.rows.length === 0 ? (
                  <p style={{ color: '#64748b', fontSize: '0.85rem' }}>No rows returned.</p>
                ) : (
                  <div className="demo-table-wrap">
                    <table className="demo-table">
                      <thead>
                        <tr>
                          {dataColumns.map((col) => (
                            <th key={col} title={col}>
                              {labelByField[col] || col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {dataResult.rows.map((row, rIdx) => (
                          <tr key={rIdx}>
                            {dataColumns.map((col) => (
                              <td key={col}>{row[col] != null ? String(row[col]) : ''}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* Raw $metadata XML Modal */}
      {rawXmlModal && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem' }}
          onClick={() => setRawXmlModal(false)}
        >
          <div
            style={{ background: '#fff', borderRadius: '10px', width: '90%', maxWidth: '1000px', maxHeight: '85vh', display: 'flex', flexDirection: 'column', padding: '1rem' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h3 style={{ margin: 0 }}>Raw $metadata XML</h3>
              <button type="button" className="btn-toggle" onClick={() => setRawXmlModal(false)}>Close</button>
            </div>
            <pre style={{ flex: 1, overflow: 'auto', background: '#f8fafc', padding: '12px', borderRadius: '6px', fontSize: '0.78rem' }}>
              {loadingRawXml ? 'Loading $metadata XML...' : rawXml}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};

export default SAPAnalyticalExplorer;
