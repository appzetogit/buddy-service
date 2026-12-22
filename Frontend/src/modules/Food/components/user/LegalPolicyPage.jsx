import { useEffect, useState } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { ArrowLeft, FileText, Loader2 } from "lucide-react"
import { motion } from "framer-motion"
import AnimatedPage from "@food/components/user/AnimatedPage"
import { Button } from "@food/components/ui/button"
import { publicGetOnce } from "@food/api"
import { sanitizeHtml } from "@shared/utils/sanitizeHtml"

export default function LegalPolicyPage({
  pageKey,
  defaultTitle = "Policy",
  backFallback = "/food/user/profile/about",
  emptyIcon: EmptyIcon = FileText,
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const [loading, setLoading] = useState(true)
  const [pageData, setPageData] = useState({ title: defaultTitle, content: "" })

  useEffect(() => {
    let cancelled = false

    const loadPage = async () => {
      try {
        setLoading(true)
        const response = await publicGetOnce(`/food/pages/${pageKey}`)
        if (cancelled) return
        if (response?.data?.success) {
          setPageData(response.data.data || { title: defaultTitle, content: "" })
        }
      } catch {
        if (!cancelled) {
          setPageData({ title: defaultTitle, content: "" })
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    loadPage()
    return () => {
      cancelled = true
    }
  }, [pageKey, defaultTitle])

  const handleBack = () => {
    const from = location.state?.from
    if (typeof from === "string" && from.trim()) {
      navigate(from)
      return
    }
    const historyIdx = window.history.state?.idx
    if (typeof historyIdx === "number" && historyIdx > 0) {
      navigate(-1)
      return
    }
    navigate(backFallback)
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-white dark:bg-[#0a0a0a] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="h-10 w-10 animate-spin text-[#CB202D]" />
          <p className="text-gray-500 font-bold uppercase tracking-widest text-xs">Loading...</p>
        </div>
      </div>
    )
  }

  return (
    <AnimatedPage className="min-h-screen bg-white dark:bg-[#0a0a0a] pb-10">
      <div className="sticky top-0 z-50 bg-white/80 dark:bg-[#0a0a0a]/80 backdrop-blur-xl border-b border-gray-100 dark:border-gray-900">
        <div className="max-w-4xl mx-auto px-4 h-16 md:h-20 flex items-center gap-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={handleBack}
            className="h-10 w-10 rounded-full hover:bg-gray-100 dark:hover:bg-gray-900 transition-all active:scale-95"
          >
            <ArrowLeft className="h-6 w-6 text-gray-900 dark:text-white" />
          </Button>
          <div className="flex-1 min-w-0">
            <h1 className="text-xl md:text-2xl font-black text-gray-900 dark:text-white tracking-tight leading-none truncate">
              {pageData.title || defaultTitle}
            </h1>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-8">
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white dark:bg-[#111] rounded-[2rem] p-6 md:p-10 shadow-sm border border-gray-50 dark:border-gray-900"
        >
          {pageData.content ? (
            <div
              className="prose prose-slate dark:prose-invert max-w-none
                prose-headings:font-black prose-headings:text-gray-900 dark:prose-headings:text-white
                prose-p:text-gray-600 dark:prose-p:text-gray-400 prose-p:leading-relaxed
                prose-strong:text-gray-900 dark:prose-strong:text-white
                prose-a:text-[#CB202D] dark:prose-a:text-[#16A34A]
                prose-li:text-gray-600 dark:prose-li:text-gray-400"
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(pageData.content) }}
            />
          ) : (
            <div className="text-center py-20">
              <EmptyIcon className="w-16 h-16 text-gray-100 dark:text-gray-800 mx-auto mb-4" />
              <p className="text-gray-400 font-medium">No content available at the moment.</p>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatedPage>
  )
}
