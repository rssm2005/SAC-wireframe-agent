import { Clock } from 'lucide-react';

const DashboardNavigation = ({ pages, activePageId, onSelectPage, updatedLabel }) => {
  return (
    <nav className="sac-nav-strip" aria-label="Sales Performance Dashboards">
      <div className="sac-nav-tabs" role="tablist">
        {pages.map((p) => {
          const isActive = p.id === activePageId;
          return (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-current={isActive ? 'page' : undefined}
              className={`sac-nav-tab ${isActive ? 'active' : ''}`}
              onClick={() => onSelectPage(p.id)}
              title={`${p.pageNum}. ${p.title}`}
            >
              {p.navLabel}
            </button>
          );
        })}
      </div>
      <div className="sac-nav-updated" title="Last simulated snapshot refresh timestamp">
        <Clock size={11} aria-hidden="true" />
        <span>{updatedLabel}</span>
      </div>
    </nav>
  );
};

export default DashboardNavigation;
