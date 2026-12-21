const DashboardSection = ({ layout = 'two', children, className = '' }) => {
  return (
    <section className={`sac-section sac-layout-${layout} ${className}`}>
      {children}
    </section>
  );
};

export default DashboardSection;
