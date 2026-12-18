import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import api from "@food/api";
import SupportInfoView, { normalizeSupportPayload } from "@food/components/shared/SupportInfoView";

const PAGES = { terms: "Terms & Conditions", privacy: "Privacy Policy", support: "Support" };

/** Public seller page (no login): content is what admin saved for sellers. */
export default function SellerLegalPage() {
  const { kind } = useParams();
  const page = PAGES[kind] ? kind : "terms";
  const [state, setState] = useState({ loading: true, data: null, failed: false });

  useEffect(() => {
    let live = true;
    setState({ loading: true, data: null, failed: false });
    document.title = `Seller ${PAGES[page]}`;
    api.get(`/food/pages/${page}?role=seller`)
      .then((res) => live && setState({ loading: false, data: res?.data?.data || null, failed: false }))
      .catch(() => live && setState({ loading: false, data: null, failed: true }));
    return () => { live = false; };
  }, [page]);

  const { loading, data, failed } = state;
  const empty = !data || (!data.content && !data.contactNumber && !data.email);

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-3xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <Link to="/seller/auth" className="text-sm font-semibold text-green-700">← Seller Login</Link>
          <nav className="flex gap-4 text-sm">
            {Object.entries(PAGES).map(([key, label]) => (
              <Link key={key} to={`/seller/legal/${key}`} className={key === page ? "font-bold text-gray-900" : "text-gray-500"}>{label}</Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 py-6">
        <div className="bg-white border border-gray-200 rounded-2xl p-5 sm:p-8">
          {loading ? <p className="text-sm text-gray-500">Loading…</p>
            : failed ? <p className="text-sm text-red-600">Unable to load this page right now. Please try again.</p>
            : empty ? <><h1 className="text-2xl font-bold mb-2">{PAGES[page]}</h1><p className="text-sm text-gray-500">This page has not been added yet.</p></>
            : page === "support" ? <SupportInfoView data={normalizeSupportPayload(data)} />
            : (
              <>
                <h1 className="text-2xl font-bold mb-4">{data.title || PAGES[page]}</h1>
                <div className="prose max-w-none text-sm text-gray-700 leading-7" dangerouslySetInnerHTML={{ __html: data.content }} />
              </>
            )}
        </div>
      </main>
    </div>
  );
}
