import { Suspense } from "react";
import { DatabaseUsageCard } from "@/components/paneles/database-usage-card";
import { PageHeading } from "@/components/ui/page-heading";

const DASHBOARD_URL = "http://172.16.210.32/public/dashboard/542d5440-9ef3-433f-bc04-0cb99bc99d80?tab=540-general-instalaciones#theme=night";
const CATEGORIAS_DELICADAS_DASHBOARD_URL = "http://172.16.210.32/public/dashboard/0ed6d465-bca7-484d-ba57-1e7ceb847b95?tab=531-categorias-delicadas#theme=night";

export default function PanelesPage() {
  return (
    <section className="metabase-page">
      <PageHeading
        eyebrow="Indicadores"
        title="Paneles"
        description="Dashboards de instalaciones y categorías delicadas en tiempo real."
      />
      <Suspense fallback={<div className="database-usage-skeleton panel" aria-hidden="true" />}>
        <DatabaseUsageCard />
      </Suspense>
      <div className="metabase-frame-wrap" style={{ width: "100%", minHeight: "70vh", overflow: "hidden", border: "1px solid #263f59", borderRadius: 12, background: "#fff" }}>
        <iframe
          className="metabase-frame"
          src={DASHBOARD_URL}
          title="Dashboard general de instalaciones"
          loading="eager"
          referrerPolicy="no-referrer"
          allowFullScreen
          style={{ display: "block", width: "100%", height: "78vh", minHeight: 620, maxHeight: 1100, border: 0, background: "#fff" }}
        />
      </div>
      <div className="metabase-frame-wrap" style={{ width: "100%", minHeight: "70vh", marginTop: 18, overflow: "hidden", border: "1px solid #263f59", borderRadius: 12, background: "#fff" }}>
        <iframe
          className="metabase-frame"
          src={CATEGORIAS_DELICADAS_DASHBOARD_URL}
          title="Dashboard de categorías delicadas"
          loading="lazy"
          referrerPolicy="no-referrer"
          allowFullScreen
          style={{ display: "block", width: "100%", height: "78vh", minHeight: 620, maxHeight: 1100, border: 0, background: "#fff" }}
        />
      </div>
      <p className="metabase-network-note">Para ver este panel, tu dispositivo tiene que estar conectado al Wi-Fi de la empresa o a su VPN.</p>
    </section>
  );
}
