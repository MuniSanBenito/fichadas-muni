import FichadasForm from "@/components/FichadasForm";
import { Suspense } from "react";

export default function Home() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          Cargando...
        </div>
      }
    >
      <FichadasForm />
    </Suspense>
  );
}
