import ProximityApp from "@/components/ProximityApp";
import dataCenters from "@/data/data-centers.json";
import type { DataCenter } from "@/lib/domain";

export default function Home() {
  return <ProximityApp dataCenters={dataCenters as DataCenter[]} />;
}
