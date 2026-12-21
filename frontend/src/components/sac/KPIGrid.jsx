const KPIGrid = ({ children, count = 6 }) => {
  return (
    <section
      className="sac-kpi-grid"
      style={{ '--kpi-cols': Math.min(7, Math.max(1, count)) }}
    >
      {children}
    </section>
  );
};

export default KPIGrid;
