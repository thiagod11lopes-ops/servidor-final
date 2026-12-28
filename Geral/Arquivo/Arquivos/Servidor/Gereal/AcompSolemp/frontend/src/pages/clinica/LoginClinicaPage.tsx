import { Navigate } from 'react-router-dom'

/** Legado — acesso da clínica agora é via /clinica/timeline com código HNMD */
export default function LoginClinicaPage() {
  return <Navigate to="/clinica/timeline" replace />
}
