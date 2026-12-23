import { useState, useEffect } from 'react';
import axios from 'axios';
import {
  Database, Sparkles, LayoutDashboard, CheckCircle2, Loader2, AlertCircle,
} from 'lucide-react';
import MultiModelWorkspace from './MultiModelWorkspace';
import ModelRecommendationsPanel from './ModelRecommendationsPanel';
import GeneratedDashboardsView from './GeneratedDashboardsView';
import KPIEditorDrawer from './KPIEditorDrawer';
import CustomKPIModal from './CustomKPIModal';
import CustomChartModal from './CustomChartModal';
import LLMBlueprintDashboard from './LLMBlueprintDashboard';
import '../sac/sacDashboard.css';

const STEPS = [
  { id: 1, title: 'CDS Model Workspace', icon: Database },
  { id: 2, title: 'Model Recommendations', icon: Sparkles },
  { id: 3, title: 'Generated Dashboards', icon: LayoutDashboard },
];

const CDSWorkspace = ({ apiBase = '', onDashboardActiveChange }) => {
  const [activeStep, setActiveStep] = useState(1);
  const [maxReachedStep, setMaxReachedStep] = useState(1);
  const [status, setStatus] = useState(null);
  const [catalogViews, setCatalogViews] = useState([]);
  const [businessAreas, setBusinessAreas] = useState([]);
  const [search, setSearch] = useState('');
  const [businessArea, setBusinessArea] = useState('all');

  const [selectedModelIds, setSelectedModelIds] = useState([]);
  const [preloadedModels, setPreloadedModels] = useState({});
  const [activePreviewId, setActivePreviewId] = useState(null);
  const [activeSubTab, setActiveSubTab] = useState('metadata'); // metadata | preview (modal tab)
  const [modelAnalyses, setModelAnalyses] = useState({});
  const [analyzingIds, setAnalyzingIds] = useState(new Set());
  const [relationships, setRelationships] = useState([]);
  const [acceptedRelIds, setAcceptedRelIds] = useState(new Set());

  const [acceptedKpiIdsByModel, setAcceptedKpiIdsByModel] = useState({});
  const [acceptedChartIdsByModel, setAcceptedChartIdsByModel] = useState({});
  const [dashboards, setDashboards] = useState([]);
  const [generatedDashboards, setGeneratedDashboards] = useState([]);

  const [editingKpiCtx, setEditingKpiCtx] = useState(null); // { modelId, scoredKpi }
  const [customKpiModelId, setCustomKpiModelId] = useState(null);
  const [customChartModelId, setCustomChartModelId] = useState(null);

  const [error, setError] = useState(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [llmBlueprint, setLlmBlueprint] = useState(null);
  const [isDesigningLlm, setIsDesigningLlm] = useState(false);

  const [privacyPolicy, setPrivacyPolicy] = useState({
    mask_customer_ids: true,
    mask_employee_ids: true,
    mask_document_ids: true,
    exclude_sensitive_fields: true,
    allow_llm_statistical_profile: true,
    allow_raw_rows_to_llm: false,
    admin_approved_for_llm: false,
  });

  useEffect(() => {
    if (onDashboardActiveChange) {
      onDashboardActiveChange((activeStep === 3 && generatedDashboards.length > 0) || Boolean(llmBlueprint));
    }
    return () => {
      if (onDashboardActiveChange) onDashboardActiveChange(false);
    };
  }, [activeStep, generatedDashboards, llmBlueprint, onDashboardActiveChange]);

  const deriveDefaultParams = (metadata) => {
    const defaults = {};
    const params = metadata?.parameters || [];
    const today = new Date();
    const yyyy = String(today.getFullYear());
    const isoDate = today.toISOString().slice(0, 10);

    params.forEach((p) => {
      const name = p?.name;
      if (!name) return;
      if (p.defaultValue !== null && p.defaultValue !== undefined && String(p.defaultValue).trim() !== '') {
        defaults[name] = String(p.defaultValue).trim().replace(/^'|'$/g, '');
        return;
      }
      const sys = String(p.systemField || '').toUpperCase();
      if (sys.includes('SYSTEM_DATE')) {
        defaults[name] = isoDate;
        return;
      }
      if (sys.includes('SYSTEM_LANGUAGE')) {
        defaults[name] = 'E';
        return;
      }
      const lowName = name.toLowerCase();
      const lowType = String(p.type || '').toLowerCase();
      if (lowName.includes('year') || lowType.includes('gjahr')) {
        defaults[name] = yyyy;
      } else if (lowName.includes('month') || lowType.includes('monat')) {
        defaults[name] = String(today.getMonth() + 1).padStart(2, '0');
      } else if (lowName.includes('quarter')) {
        defaults[name] = String(Math.floor(today.getMonth() / 3) + 1);
      } else if (lowName.includes('date') || lowType.includes('dats')) {
        defaults[name] = isoDate;
      } else if (lowName.includes('lang') || lowType.includes('spras')) {
        defaults[name] = 'E';
      } else if (lowName.includes('curr') || lowType.includes('waers')) {
        defaults[name] = 'USD';
      } else if (lowName.includes('exchange') || lowType.includes('kurst')) {
        defaults[name] = 'M';
      } else if (lowName.includes('company') || lowType.includes('bukrs')) {
        defaults[name] = '1000';
      } else if (lowType.includes('numc')) {
        const mLen = lowType.match(/numc\s*\(\s*(\d+)\s*\)/);
        const n = mLen ? parseInt(mLen[1], 10) : 2;
        defaults[name] = n >= 2 ? '01'.padStart(n, '0').slice(-n) : '1';
      } else {
        defaults[name] = '1';
      }
    });
    return defaults;
  };

  const preloadViewInBackground = async (rawModelId, isCancelled = () => false) => {
    const modelId = (rawModelId || '').trim().toUpperCase();
    if (!modelId) return;

    setPreloadedModels((prev) => {
      const existing = prev[modelId];
      if (existing && (existing.ready || existing.loadingMetadata || existing.loadingData)) {
        return prev;
      }
      return {
        ...prev,
        [modelId]: {
          ...(existing || {}),
          loadingMetadata: true,
          loadingData: true,
          metadataError: null,
          dataError: null,
        },
      };
    });

    let metadata = null;
    let derivedParams = {};
    try {
      const metaRes = await axios.get(`${apiBase}/api/metadata/${encodeURIComponent(modelId)}`);
      if (isCancelled()) return;
      metadata = metaRes.data;
      derivedParams = deriveDefaultParams(metadata);
      setPreloadedModels((prev) => ({
        ...prev,
        [modelId]: {
          ...(prev[modelId] || {}),
          loadingMetadata: false,
          metadata,
          metadataLoaded: true,
          metadataError: null,
          paramValues: { ...derivedParams, ...(prev[modelId]?.paramValues || {}) },
        },
      }));
    } catch (mErr) {
      if (isCancelled()) return;
      const payload = mErr.response?.data;
      const msg = payload?.detail
        ? `${payload.detail}${payload.url ? ` (URL: ${payload.url})` : ''}`
        : mErr.message;
      setPreloadedModels((prev) => ({
        ...prev,
        [modelId]: {
          ...(prev[modelId] || {}),
          loadingMetadata: false,
          loadingData: false,
          metadataLoaded: false,
          metadataError: msg,
          ready: false,
        },
      }));
      return;
    }

    try {
      const hasParams = Object.values(derivedParams).some((v) => v !== null && String(v).trim() !== '');
      const dataRes = await axios.get(`${apiBase}/api/data/${encodeURIComponent(modelId)}`, {
        params: {
          top: 20,
          ...(hasParams ? { params: JSON.stringify(derivedParams) } : {}),
        },
      });
      if (isCancelled()) return;
      const data = dataRes.data;
      setPreloadedModels((prev) => ({
        ...prev,
        [modelId]: {
          ...(prev[modelId] || {}),
          loadingData: false,
          data,
          dataLoaded: true,
          dataError: null,
          paramValues: { ...derivedParams, ...(prev[modelId]?.paramValues || {}) },
          ready: Boolean(metadata && data),
        },
      }));
    } catch (dErr) {
      if (isCancelled()) return;
      const payload = dErr.response?.data;
      const msg = payload?.detail
        ? `${payload.detail}${payload.url ? ` (URL: ${payload.url})` : ''}`
        : dErr.message;
      setPreloadedModels((prev) => ({
        ...prev,
        [modelId]: {
          ...(prev[modelId] || {}),
          loadingData: false,
          dataLoaded: false,
          dataError: msg,
          ready: false,
        },
      }));
    }
  };

  useEffect(() => {
    let cancelled = false;
    const loadStatus = async () => {
      try {
        const statusRes = await axios.get(`${apiBase}/api/v1/cds/status`);
        if (!cancelled) setStatus(statusRes.data);
      } catch (err) {
        if (!cancelled) setError(`Unable to load SAP CDS status (${err.message}).`);
      }
    };
    loadStatus();
    return () => { cancelled = true; };
  }, [apiBase]);

  useEffect(() => {
    let cancelled = false;
    const trimmed = search.trim();
    if (!trimmed) {
      setCatalogViews([]);
      setBusinessAreas([]);
      return () => { cancelled = true; };
    }

    const timer = setTimeout(async () => {
      try {
        setError(null);
        const viewsRes = await axios.get(`${apiBase}/api/v1/cds/views`, {
          params: { search: trimmed, business_area: businessArea !== 'all' ? businessArea : undefined },
        });
        if (cancelled) return;
        const list = viewsRes.data?.views || [];
        setCatalogViews(list);
        setBusinessAreas(viewsRes.data?.business_areas || []);

        // Auto-load metadata and 20-row preview for retrieved CDS views (concurrency = 3)
        const queue = list.map((v) => v.cds_technical_name).filter(Boolean);
        const worker = async () => {
          while (queue.length > 0 && !cancelled) {
            const nextId = queue.shift();
            if (nextId) {
              await preloadViewInBackground(nextId, () => cancelled);
            }
          }
        };
        await Promise.all([worker(), worker(), worker()]);
      } catch (err) {
        if (!cancelled) setError(`Unable to load SAP CDS Views (${err.message}).`);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [apiBase, search, businessArea]);

  const markStep = (step) => {
    setActiveStep(step);
    setMaxReachedStep((prev) => Math.max(prev, step));
  };

  const handleLoadMetadata = async (rawModelId) => {
    const modelId = (rawModelId || '').trim().toUpperCase();
    if (!modelId) return;
    setActivePreviewId(modelId);
    setActiveSubTab('metadata');
    const curState = preloadedModels[modelId];
    if (curState?.metadataLoaded || curState?.loadingMetadata) return;

    setPreloadedModels((prev) => ({
      ...prev,
      [modelId]: {
        ...(prev[modelId] || {}),
        loadingMetadata: true,
        metadataError: null,
      },
    }));
    try {
      const metaRes = await axios.get(`${apiBase}/api/metadata/${encodeURIComponent(modelId)}`);
      const metadata = metaRes.data;
      const derivedParams = deriveDefaultParams(metadata);
      setPreloadedModels((prev) => {
        const cur = prev[modelId] || {};
        const ready = Boolean(metadata && cur.data && !cur.dataError);
        return {
          ...prev,
          [modelId]: {
            ...cur,
            loadingMetadata: false,
            metadata,
            metadataLoaded: true,
            metadataError: null,
            paramValues: { ...derivedParams, ...(cur.paramValues || {}) },
            ready,
          },
        };
      });
    } catch (mErr) {
      const payload = mErr.response?.data;
      const msg = payload?.detail
        ? `${payload.detail}${payload.url ? ` (URL: ${payload.url})` : ''}`
        : mErr.message;
      setPreloadedModels((prev) => ({
        ...prev,
        [modelId]: {
          ...(prev[modelId] || {}),
          loadingMetadata: false,
          metadataLoaded: false,
          metadataError: msg,
          ready: false,
        },
      }));
    }
  };

  const handleLoadPreview = async (rawModelId, paramOverrides = null) => {
    const modelId = (rawModelId || '').trim().toUpperCase();
    if (!modelId) return;
    setActivePreviewId(modelId);
    setActiveSubTab('preview');
    const curState = preloadedModels[modelId];
    if (!paramOverrides && (curState?.dataLoaded || curState?.loadingData)) return;

    setPreloadedModels((prev) => ({
      ...prev,
      [modelId]: {
        ...(prev[modelId] || {}),
        loadingData: true,
        dataError: null,
      },
    }));
    try {
      const existingParams = paramOverrides ?? (preloadedModels[modelId]?.paramValues || {});
      const hasParams = Object.values(existingParams).some((v) => v !== null && String(v).trim() !== '');
      const dataRes = await axios.get(`${apiBase}/api/data/${encodeURIComponent(modelId)}`, {
        params: {
          top: 20,
          ...(hasParams ? { params: JSON.stringify(existingParams) } : {}),
        },
      });
      const data = dataRes.data;
      setPreloadedModels((prev) => {
        const cur = prev[modelId] || {};
        const ready = Boolean(cur.metadataLoaded && cur.metadata && data);
        return {
          ...prev,
          [modelId]: {
            ...cur,
            loadingData: false,
            data,
            dataLoaded: true,
            dataError: null,
            paramValues: existingParams,
            ready,
          },
        };
      });
    } catch (dErr) {
      const payload = dErr.response?.data;
      const msg = payload?.detail
        ? `${payload.detail}${payload.url ? ` (URL: ${payload.url})` : ''}`
        : dErr.message;
      setPreloadedModels((prev) => ({
        ...prev,
        [modelId]: {
          ...(prev[modelId] || {}),
          loadingData: false,
          dataLoaded: false,
          dataError: msg,
          ready: false,
        },
      }));
    }
  };

  const handleUpdatePreloadParam = (modelId, paramName, value) => {
    setPreloadedModels((prev) => {
      const cur = prev[modelId] || {};
      return {
        ...prev,
        [modelId]: {
          ...cur,
          paramValues: {
            ...(cur.paramValues || {}),
            [paramName]: value,
          },
        },
      };
    });
  };

  const handleAddModel = (modelId) => {
    if (!preloadedModels[modelId]?.ready) return;
    setSelectedModelIds((prev) => (prev.includes(modelId) ? prev : [...prev, modelId]));
  };

  const handleRemoveModel = (modelId) => {
    setSelectedModelIds((prev) => prev.filter((id) => id !== modelId));
    setRelationships((prev) => prev.filter((r) => r.source_model !== modelId && r.target_model !== modelId));
  };

  const analyzeOneModel = async (modelId, policyOverride = privacyPolicy) => {
    setAnalyzingIds((prev) => new Set([...prev, modelId]));
    try {
      const res = await axios.post(`${apiBase}/api/v1/cds/analyze-model`, {
        model_id: modelId,
        actual_limit: 20,
        synthetic_count: 50,
        seed: 42,
        privacy_policy: policyOverride,
        params: preloadedModels[modelId]?.paramValues || {},
        preloaded_actual_rows: preloadedModels[modelId]?.data?.rows || [],
      });
      const data = res.data;
      const preloadedRows = preloadedModels[modelId]?.data?.rows || [];
      if ((!data.actual_rows || data.actual_rows.length === 0) && preloadedRows.length > 0) {
        const canonByLower = {};
        (data.classified_model?.fields || []).forEach((f) => {
          if (f.technical_name) canonByLower[f.technical_name.toLowerCase()] = f.technical_name;
        });
        const coercedRows = preloadedRows.map((r) => {
          const out = { __lineage: 'actual' };
          Object.keys(r).forEach((k) => {
            const canonK = canonByLower[String(k).toLowerCase()] || k;
            let val = r[k];
            if (typeof val === 'string' && /^-?\d+(\.\d+)?$/.test(val.trim())) {
              const num = Number(val.trim());
              if (!Number.isNaN(num)) val = num;
            }
            out[canonK] = val;
          });
          return out;
        });
        data.actual_rows = coercedRows;
        if (!data.exploratory_rows || data.exploratory_rows.length < 70) {
          const dummyRows = [];
          for (let i = 0; i < 50; i += 1) {
            const base = coercedRows[i % coercedRows.length];
            const next = { ...base, __lineage: 'synthetic' };
            Object.keys(next).forEach((k) => {
              if (k !== '__lineage' && typeof next[k] === 'number') {
                const factor = 0.78 + ((i * 17) % 45) / 100;
                next[k] = Number((next[k] * factor).toFixed(2));
              }
            });
            dummyRows.push(next);
          }
          data.exploratory_rows = [...coercedRows, ...dummyRows];
        }
      }
      // Ensure at least 4 recommended charts per model
      const curCharts = [...(data.recommended_charts || [])];
      if (curCharts.length < 4) {
        const cm = data.classified_model || {};
        const availDims = [
          ...(cm.dimensions || []).filter((d) => !d.is_hidden),
          ...(cm.time_dimensions || []).filter((d) => !d.is_hidden),
        ];
        const availMeas = (cm.measures || []).filter((m) => !m.is_hidden);
        const existingSigs = new Set(curCharts.map((c) => `${c.measure}__${(c.dimensions || []).join(',')}`));
        const chartTypes = ['bar_column', 'donut', 'line', 'stacked_bar_column'];
        let tIdx = 0;
        for (const d of availDims) {
          if (curCharts.length >= 4) break;
          for (const m of availMeas) {
            if (curCharts.length >= 4) break;
            const sig = `${m.technical_name}__${d.technical_name}`;
            if (existingSigs.has(sig)) continue;
            existingSigs.add(sig);
            const ctype = chartTypes[tIdx % chartTypes.length];
            tIdx += 1;
            curCharts.push({
              chart_id: `ch_${modelId.toLowerCase()}_auto_${curCharts.length + 1}`,
              source_model_id: modelId,
              source_model_name: cm.display_name || modelId,
              chart_type: ctype,
              sac_display_name: ctype === 'donut' ? 'Donut' : ctype === 'line' ? 'Line' : 'Bar / Column',
              measure: m.technical_name,
              secondary_measure: null,
              dimensions: [d.technical_name],
              aggregation: 'SUM',
              title: `${m.label || m.technical_name} by ${d.label || d.technical_name}`,
              subtitle: cm.display_name || modelId,
              analytical_question: `How does ${m.label || m.technical_name} vary by ${d.label || d.technical_name}?`,
              business_purpose: `Breaks down ${m.label || m.technical_name} across ${d.label || d.technical_name}.`,
              suitability_score: Math.max(75, 84 - curCharts.length),
              sac_compatible: true,
            });
          }
        }
        data.recommended_charts = curCharts;
      }

      setModelAnalyses((prev) => ({ ...prev, [modelId]: data }));
      setAcceptedKpiIdsByModel((prev) => ({
        ...prev,
        [modelId]: prev[modelId] || new Set((data.scored_kpis || []).map((s) => s.kpi.kpi_id)),
      }));
      setAcceptedChartIdsByModel((prev) => ({
        ...prev,
        [modelId]: new Set((data.recommended_charts || []).map((c) => c.chart_id)),
      }));
      return data;
    } finally {
      setAnalyzingIds((prev) => {
        const next = new Set(prev);
        next.delete(modelId);
        return next;
      });
    }
  };

  const handleAnalyzeAll = async () => {
    if (selectedModelIds.length === 0) return;
    setError(null);
    try {
      // Analyze each selected model independently (no cross-contamination)
      await Promise.all(selectedModelIds.map((mid) => analyzeOneModel(mid)));

      if (selectedModelIds.length >= 2) {
        const crossRes = await axios.post(`${apiBase}/api/v1/cds/cross-model-analysis`, {
          model_ids: selectedModelIds,
        });
        const rels = crossRes.data?.relationships || [];
        setRelationships(rels);
        setAcceptedRelIds(new Set(rels.filter((r) => r.validation_status === 'valid').map((r) => r.relationship_id)));
      } else {
        setRelationships([]);
        setAcceptedRelIds(new Set());
      }
      setMaxReachedStep((prev) => Math.max(prev, 3));
      setActiveStep(2);
    } catch (err) {
      setError(err.response?.data?.detail || err.message);
    }
  };

  const handleEnterCompose = () => {
    if (dashboards.length === 0) {
      // Pre-populate Option A (one dashboard per model) as an editable starting composition
      const init = selectedModelIds
        .filter((mid) => Boolean(modelAnalyses[mid]))
        .map((mid) => {
          const an = modelAnalyses[mid];
          const kSet = acceptedKpiIdsByModel[mid] || new Set();
          const cSet = acceptedChartIdsByModel[mid] || new Set();
          const widgets = [
            ...(an.scored_kpis || []).filter((s) => kSet.has(s.kpi.kpi_id)).map((s) => ({
              widget_id: `${mid}__${s.kpi.kpi_id}`,
              kind: 'kpi',
              source_model_id: mid,
              size: 'kpi',
              kpi: s.kpi,
              label: s.kpi.kpi_name,
            })),
            ...(an.recommended_charts || []).filter((c) => cSet.has(c.chart_id)).map((c) => ({
              widget_id: `${mid}__${c.chart_id}`,
              kind: 'chart',
              source_model_id: mid,
              size: 'third',
              chart: c,
              label: c.title,
            })),
          ];
          const shortName = an.package?.metadata?.display_name?.split('(')[0]?.trim() || mid;
          return {
            dashboard_id: `dash_${mid.toLowerCase()}`,
            name: `${shortName} Dashboard`,
            layout_mode: 'per_model',
            widgets,
          };
        });
      setDashboards(init);
    }
    markStep(3);
  };

  const handleGenerateDashboards = async () => {
    setIsGenerating(true);
    setError(null);
    try {
      const composedDashboards = selectedModelIds
        .filter((mid) => Boolean(modelAnalyses[mid]))
        .map((mid) => {
          const an = modelAnalyses[mid];
          const kSet = acceptedKpiIdsByModel[mid] || new Set();
          const cSet = acceptedChartIdsByModel[mid] || new Set();
          const widgets = [
            ...(an.scored_kpis || []).filter((s) => kSet.has(s.kpi.kpi_id)).map((s) => ({
              widget_id: `${mid}__${s.kpi.kpi_id}`,
              kind: 'kpi',
              source_model_id: mid,
              size: 'kpi',
              kpi: s.kpi,
              label: s.kpi.kpi_name,
            })),
            ...(an.recommended_charts || []).filter((c) => cSet.has(c.chart_id)).map((c) => ({
              widget_id: `${mid}__${c.chart_id}`,
              kind: 'chart',
              source_model_id: mid,
              size: 'third',
              chart: c,
              label: c.title,
            })),
          ];
          const shortName = an.package?.metadata?.display_name?.split('(')[0]?.trim() || mid;
          return {
            dashboard_id: `dash_${mid.toLowerCase()}`,
            name: `${shortName} Dashboard`,
            layout_mode: 'per_model',
            widgets,
          };
        });
      setDashboards(composedDashboards);

      const acceptedRels = relationships.filter((r) => acceptedRelIds.has(r.relationship_id));
      const res = await axios.post(`${apiBase}/api/v1/cds/generate-dashboards`, {
        dashboards: composedDashboards,
        accepted_relationships: acceptedRels,
      });
      setLlmBlueprint(null);
      setGeneratedDashboards(res.data?.dashboards || []);
      markStep(3);
    } catch (err) {
      setError(err.response?.data?.detail || err.message);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRunLlmDesigner = async () => {
    if (selectedModelIds.length === 0) return;
    setIsDesigningLlm(true);
    setError(null);
    try {
      const actualByModel = {};
      const customKpis = [];
      selectedModelIds.forEach((mid) => {
        const an = modelAnalyses[mid];
        if (an?.actual_rows) actualByModel[mid] = an.actual_rows;
        (an?.scored_kpis || []).forEach((s) => {
          if (s.is_custom) customKpis.push(s.kpi);
        });
      });
      const res = await axios.post(`${apiBase}/api/v1/cds/llm-design-dashboard`, {
        model_ids: selectedModelIds,
        custom_kpis: customKpis,
        actual_records_by_model: actualByModel,
      });
      setLlmBlueprint(res.data);
    } catch (err) {
      setError(err.response?.data?.detail || err.message);
    } finally {
      setIsDesigningLlm(false);
    }
  };

  if (llmBlueprint) {
    return (
      <LLMBlueprintDashboard
        blueprint={llmBlueprint}
        modelAnalyses={modelAnalyses}
        onBack={() => setLlmBlueprint(null)}
      />
    );
  }

  if (activeStep === 3 && generatedDashboards.length > 0) {
    return (
      <GeneratedDashboardsView
        generatedDashboards={generatedDashboards}
        modelAnalyses={modelAnalyses}
        onBackToCompose={() => setActiveStep(2)}
      />
    );
  }

  return (
    <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
      <div className="dashboard-pane" style={{ padding: '1.25rem 1.75rem' }}>
        <div className="demo-stepper">
          {STEPS.map((s, idx) => {
            const Icon = s.icon;
            const isActive = activeStep === s.id;
            const isDone = maxReachedStep > s.id || (s.id === 3 && generatedDashboards.length > 0);
            const isClickable = s.id <= maxReachedStep;
            return (
              <div key={s.id} style={{ display: 'flex', alignItems: 'center', flex: idx < STEPS.length - 1 ? 1 : 'none' }}>
                <button
                  type="button"
                  className={`demo-step-btn ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}`}
                  onClick={() => isClickable && setActiveStep(s.id)}
                  disabled={!isClickable}
                >
                  <span className="demo-step-num">{isDone && !isActive ? <CheckCircle2 size={14} /> : s.id}</span>
                  <Icon size={14} />
                  <span className="demo-step-title">{s.title}</span>
                </button>
                {idx < STEPS.length - 1 && <div className={`demo-step-line ${maxReachedStep > s.id ? 'done' : ''}`} />}
              </div>
            );
          })}
        </div>

        {error && (
          <div className="error-banner" style={{ marginBottom: '1rem' }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {analyzingIds.size > 0 && (
          <div className="demo-loading-bar">
            <Loader2 size={18} className="spin" color="#1769C2" />
            <span>Independently analyzing {analyzingIds.size} CDS Consumption View(s)...</span>
          </div>
        )}

        {activeStep === 1 && (
          <MultiModelWorkspace
            status={status}
            catalogViews={catalogViews}
            businessAreas={businessAreas}
            search={search}
            onSearchChange={setSearch}
            businessArea={businessArea}
            onBusinessAreaChange={setBusinessArea}
            selectedModelIds={selectedModelIds}
            preloadedModels={preloadedModels}
            activePreviewId={activePreviewId}
            activeSubTab={activeSubTab}
            onSetActiveSubTab={setActiveSubTab}
            onSetActivePreviewId={setActivePreviewId}
            onLoadMetadata={handleLoadMetadata}
            onLoadPreview={handleLoadPreview}
            onUpdatePreloadParam={handleUpdatePreloadParam}
            onAddModel={handleAddModel}
            onRemoveModel={handleRemoveModel}
            modelAnalyses={modelAnalyses}
            analyzingIds={analyzingIds}
            relationships={relationships}
            acceptedRelIds={acceptedRelIds}
            onToggleRelationship={(relId) => {
              setAcceptedRelIds((prev) => {
                const next = new Set(prev);
                if (next.has(relId)) next.delete(relId);
                else next.add(relId);
                return next;
              });
            }}
            onAnalyzeAll={handleAnalyzeAll}
            onNextToReview={() => markStep(2)}
            privacyPolicy={privacyPolicy}
            onChangePrivacyPolicy={(nextPol) => {
              setPrivacyPolicy(nextPol);
            }}
            onReExtractModelData={(mid) => analyzeOneModel(mid, privacyPolicy)}
          />
        )}

        {activeStep === 2 && (
          <ModelRecommendationsPanel
            selectedModelIds={selectedModelIds}
            modelAnalyses={modelAnalyses}
            acceptedKpiIdsByModel={acceptedKpiIdsByModel}
            acceptedChartIdsByModel={acceptedChartIdsByModel}
            onToggleKpi={(mid, kpiId) => {
              setAcceptedKpiIdsByModel((prev) => {
                const next = new Set(prev[mid] || []);
                if (next.has(kpiId)) next.delete(kpiId);
                else next.add(kpiId);
                return { ...prev, [mid]: next };
              });
            }}
            onToggleChart={(mid, chId) => {
              setAcceptedChartIdsByModel((prev) => {
                const next = new Set(prev[mid] || []);
                if (next.has(chId)) next.delete(chId);
                else next.add(chId);
                return { ...prev, [mid]: next };
              });
            }}
            onEditKpi={(mid, scoredKpi) => setEditingKpiCtx({ modelId: mid, scoredKpi })}
            onOpenCustomKpi={(mid) => setCustomKpiModelId(mid)}
            onOpenCustomChart={(mid) => setCustomChartModelId(mid)}
            onUpdateChart={(mid, chartId, patch) => {
              setModelAnalyses((prev) => ({
                ...prev,
                [mid]: {
                  ...prev[mid],
                  recommended_charts: prev[mid].recommended_charts.map((c) => (c.chart_id === chartId ? { ...c, ...patch } : c)),
                },
              }));
            }}
            onRemoveChart={(mid, chartId) => {
              setModelAnalyses((prev) => ({
                ...prev,
                [mid]: {
                  ...prev[mid],
                  recommended_charts: prev[mid].recommended_charts.filter((c) => c.chart_id !== chartId),
                },
              }));
            }}
            onMoveKpi={(mid, idx, dir) => {
              setModelAnalyses((prev) => {
                const list = [...(prev[mid]?.scored_kpis || [])];
                const t = idx + dir;
                if (t < 0 || t >= list.length) return prev;
                const [moved] = list.splice(idx, 1);
                list.splice(t, 0, moved);
                return { ...prev, [mid]: { ...prev[mid], scored_kpis: list } };
              });
            }}
            onMoveChart={(mid, idx, dir) => {
              setModelAnalyses((prev) => {
                const list = [...(prev[mid]?.recommended_charts || [])];
                const t = idx + dir;
                if (t < 0 || t >= list.length) return prev;
                const [moved] = list.splice(idx, 1);
                list.splice(t, 0, moved);
                return { ...prev, [mid]: { ...prev[mid], recommended_charts: list } };
              });
            }}
            onNextToCompose={handleGenerateDashboards}
            isGenerating={isGenerating}
          />
        )}

        {editingKpiCtx && (
          <KPIEditorDrawer
            key={editingKpiCtx.scoredKpi?.kpi?.kpi_id}
            open={true}
            scoredKpi={editingKpiCtx.scoredKpi}
            classifiedModel={modelAnalyses[editingKpiCtx.modelId]?.classified_model}
            actualRecords={modelAnalyses[editingKpiCtx.modelId]?.actual_rows || []}
            apiBase={apiBase}
            onSave={(updated) => {
              const mid = editingKpiCtx.modelId;
              setModelAnalyses((prev) => ({
                ...prev,
                [mid]: {
                  ...prev[mid],
                  scored_kpis: prev[mid].scored_kpis.map((s) => (s.kpi.kpi_id === updated.kpi.kpi_id ? updated : s)),
                },
              }));
              setEditingKpiCtx(null);
            }}
            onCancel={() => setEditingKpiCtx(null)}
          />
        )}

        {customKpiModelId && (
          <CustomKPIModal
            open={true}
            classifiedModel={modelAnalyses[customKpiModelId]?.classified_model}
            actualRecords={modelAnalyses[customKpiModelId]?.actual_rows || []}
            apiBase={apiBase}
            onCreate={(newKpi) => {
              setModelAnalyses((prev) => ({
                ...prev,
                [customKpiModelId]: {
                  ...prev[customKpiModelId],
                  scored_kpis: [newKpi, ...(prev[customKpiModelId]?.scored_kpis || [])],
                },
              }));
              setAcceptedKpiIdsByModel((prev) => ({
                ...prev,
                [customKpiModelId]: new Set([...(prev[customKpiModelId] || []), newKpi.kpi.kpi_id]),
              }));
            }}
            onClose={() => setCustomKpiModelId(null)}
          />
        )}

        {customChartModelId && (
          <CustomChartModal
            open={true}
            classifiedModel={modelAnalyses[customChartModelId]?.classified_model}
            apiBase={apiBase}
            onCreate={(newChart) => {
              setModelAnalyses((prev) => ({
                ...prev,
                [customChartModelId]: {
                  ...prev[customChartModelId],
                  recommended_charts: [newChart, ...(prev[customChartModelId]?.recommended_charts || [])],
                },
              }));
              setAcceptedChartIdsByModel((prev) => ({
                ...prev,
                [customChartModelId]: new Set([...(prev[customChartModelId] || []), newChart.chart_id]),
              }));
            }}
            onClose={() => setCustomChartModelId(null)}
          />
        )}
      </div>
    </div>
  );
};

export default CDSWorkspace;
