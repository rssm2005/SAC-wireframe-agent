import { useState } from 'react';
import { Pencil, Trash2, Plus, ArrowUp, ArrowDown } from 'lucide-react';
import WidgetRenderer from './WidgetRenderer';
import ChartBuilderPane from './ChartBuilderPane';
import { generateChartTitle, CHART_TYPE_LABELS } from '../utils/chartUtils';

const DashboardGrid = ({
  widgets,
  mockDataset,
  availableMetadata,
  onUpdateWidget,
  onDeleteWidget,
  onAddWidget,
  onMoveWidget,
  editMode,
  skipSimulatedDelay = false,
}) => {
  const [editingWidgetId, setEditingWidgetId] = useState(null);

  return (
    <div className="dashboard-grid">
      {widgets.map((widget, idx) => {
        const isFullWidth = widget.type === 'table' || (widget.layout?.width >= 1200);
        const colSpan = isFullWidth
          ? 24
          : Math.max(6, Math.min(24, Math.round(((widget.layout?.width || 740) / 1536) * 24)));
        const chartHeight = widget.layout?.height || (widget.type === 'table' ? 480 : 320);
        return (
          <div
            key={widget.id || idx}
            className="widget-card"
            style={{
              gridColumn: `span ${colSpan}`,
              position: 'relative',
              zIndex: editingWidgetId === widget.id ? 10 : 1,
              border: editMode ? '1px dashed #94a3b8' : undefined,
            }}
          >
            {/* Widget Header with editable title */}
            <div className="widget-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div className="widget-title-container" style={{ flex: 1, marginRight: '16px' }}>
                {editMode ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <input
                      type="text"
                      value={widget.custom_title ?? generateChartTitle(widget.bindings, widget.type)}
                      onChange={(e) => onUpdateWidget(widget.id, { ...widget, custom_title: e.target.value })}
                      style={{
                        width: '100%',
                        padding: '4px 8px',
                        fontSize: '1rem',
                        fontWeight: 600,
                        color: '#1e293b',
                        border: '1px solid #cbd5e1',
                        borderRadius: '4px',
                        background: '#ffffff'
                      }}
                      placeholder="Enter Chart Title..."
                      onClick={(e) => e.stopPropagation()}
                    />
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>
                        ID: {widget.id || `w_${idx + 1}`}
                      </span>
                      <span style={{ fontSize: '0.7rem', color: '#3b82f6', fontWeight: 600 }}>
                        • {CHART_TYPE_LABELS[widget.type] || widget.type}
                      </span>
                    </div>
                  </div>
                ) : (
                  <h3 className="widget-title" style={{ margin: 0, display: 'flex', flexDirection: 'column' }}>
                    <span>{widget.custom_title || generateChartTitle(widget.bindings, widget.type)}</span>
                    <span style={{ fontSize: '0.7rem', color: '#94a3b8', fontWeight: 'normal', marginTop: '2px' }}>
                      {CHART_TYPE_LABELS[widget.type] || widget.type.replace(/_/g, ' ').toUpperCase()}
                    </span>
                  </h3>
                )}
              </div>
            </div>

            {/* Edit Toolbar: Change Chart Type, Width Toggle, Reorder (Up/Down), Edit Bindings, Delete */}
            {editMode && onUpdateWidget && (
              <div className="widget-edit-toolbar" style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 10px',
                marginBottom: '12px',
                background: '#f8fafc',
                borderRadius: '6px',
                border: '1px solid #e2e8f0',
                flexWrap: 'wrap',
                gap: '8px',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '11px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>Chart Type:</span>
                  <select
                    value={widget.type || 'bar_column'}
                    onChange={(e) => onUpdateWidget(widget.id, { ...widget, type: e.target.value })}
                    style={{
                      padding: '3px 8px',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      borderRadius: '4px',
                      border: '1px solid #cbd5e1',
                      background: '#ffffff',
                      color: '#334155',
                      cursor: 'pointer',
                    }}
                  >
                    {Object.entries(CHART_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>{label}</option>
                    ))}
                  </select>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {widget.type !== 'table' && (
                    <button
                      type="button"
                      onClick={() => onUpdateWidget(widget.id, {
                        ...widget,
                        layout: { ...(widget.layout || {}), width: isFullWidth ? 740 : 1536 },
                      })}
                      style={{
                        padding: '3px 8px',
                        fontSize: '11px',
                        fontWeight: 600,
                        borderRadius: '4px',
                        border: '1px solid #cbd5e1',
                        background: isFullWidth ? '#eff6ff' : '#ffffff',
                        color: isFullWidth ? '#2563eb' : '#475569',
                        cursor: 'pointer',
                      }}
                      title="Toggle chart width between Half (12 cols) and Full (24 cols)"
                    >
                      {isFullWidth ? 'Width: Full' : 'Width: Half'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => onMoveWidget && onMoveWidget(idx, -1)}
                    style={{
                      padding: '3px 8px',
                      fontSize: '11px',
                      fontWeight: 600,
                      borderRadius: '4px',
                      border: '1px solid #cbd5e1',
                      background: idx === 0 ? '#f1f5f9' : '#ffffff',
                      color: idx === 0 ? '#94a3b8' : '#475569',
                      cursor: idx === 0 ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '3px',
                    }}
                    title="Move chart up in layout order"
                  >
                    <ArrowUp size={12} /> Up
                  </button>

                  <button
                    type="button"
                    disabled={idx === widgets.length - 1}
                    onClick={() => onMoveWidget && onMoveWidget(idx, 1)}
                    style={{
                      padding: '3px 8px',
                      fontSize: '11px',
                      fontWeight: 600,
                      borderRadius: '4px',
                      border: '1px solid #cbd5e1',
                      background: idx === widgets.length - 1 ? '#f1f5f9' : '#ffffff',
                      color: idx === widgets.length - 1 ? '#94a3b8' : '#475569',
                      cursor: idx === widgets.length - 1 ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '3px',
                    }}
                    title="Move chart down in layout order"
                  >
                    <ArrowDown size={12} /> Down
                  </button>

                  <button
                    type="button"
                    style={{
                      padding: '3px 8px',
                      fontSize: '11px',
                      fontWeight: 600,
                      borderRadius: '4px',
                      border: editingWidgetId === widget.id ? '1px solid #3b82f6' : '1px solid #cbd5e1',
                      background: editingWidgetId === widget.id ? '#eff6ff' : '#ffffff',
                      color: editingWidgetId === widget.id ? '#3b82f6' : '#475569',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                    onClick={() => setEditingWidgetId(editingWidgetId === widget.id ? null : widget.id)}
                    title="Configure dimensions & measures"
                  >
                    <Pencil size={12} /> Bindings
                  </button>

                  <button
                    type="button"
                    style={{
                      padding: '3px 8px',
                      fontSize: '11px',
                      fontWeight: 600,
                      borderRadius: '4px',
                      border: '1px solid #fecaca',
                      background: '#fff1f2',
                      color: '#ef4444',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '3px',
                    }}
                    onClick={() => {
                      if (window.confirm("Are you sure you want to remove this chart from the dashboard?")) {
                        onDeleteWidget(widget.id);
                      }
                    }}
                    title="Remove Chart"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            )}

            {/* In-place Chart Builder Pane for dimensions & measures */}
            {editingWidgetId === widget.id && onUpdateWidget && (
              <div style={{ padding: '0 8px', marginBottom: '16px' }}>
                <ChartBuilderPane
                  item={widget}
                  isWidget={true}
                  availableMetadata={availableMetadata}
                  onChange={(updatedWidget) => onUpdateWidget(widget.id, updatedWidget)}
                />
              </div>
            )}

            {/* Chart visualization */}
            <div className="widget-chart-container" style={{ height: `${chartHeight}px`, minHeight: `${chartHeight}px`, maxHeight: `${chartHeight}px`, width: '100%', position: 'relative' }}>
              <WidgetRenderer widget={widget} mockDataset={mockDataset} skipSimulatedDelay={skipSimulatedDelay} />
            </div>
          </div>
        );
      })}

      {/* Add New Widget card in Edit Mode */}
      {editMode && onAddWidget && (
        <div
          className="widget-card widget-add-card"
          style={{
            gridColumn: 'span 12',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '260px',
            cursor: 'pointer',
            border: '2px dashed #93c5fd',
            backgroundColor: '#f8fafc',
            borderRadius: '8px',
          }}
          onClick={onAddWidget}
        >
          <div style={{ width: '48px', height: '48px', borderRadius: '50%', backgroundColor: '#dbeafe', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '12px' }}>
            <Plus size={24} color="#2563eb" />
          </div>
          <h3 style={{ margin: 0, color: '#1e40af', fontSize: '1.05rem', fontWeight: 600 }}>Add New Chart</h3>
          <p style={{ margin: '6px 0 0 0', color: '#64748b', fontSize: '0.85rem', textAlign: 'center' }}>Click to append a new customizable chart to this dashboard page.</p>
        </div>
      )}
    </div>
  );
};

export default DashboardGrid;
