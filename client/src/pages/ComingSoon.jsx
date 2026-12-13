import { Link } from 'react-router-dom';
import { PageHeader } from '../components/ui.jsx';

// Placeholder for screens that arrive in Phase 7
export default function ComingSoon({ title, backTo, backLabel }) {
  return (
    <>
      <PageHeader title={title} subtitle="This screen is built in the next phase." />
      <Link to={backTo} className="font-bold text-tick-dark underline">
        {backLabel}
      </Link>
    </>
  );
}