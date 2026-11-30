'use client'

import React from 'react'
import Link from 'next/link'
import { ArrowRight, History, Info } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { useModulePermissions } from '@/components/permissions/ModulePermissionsProvider'
import Container from '@/components/Container'
import { RequireAuth } from '@/components/RouteGuards'
import CategoriasFreezeDetector from './CategoriasFreezeDetector'
import styles from './CategoriasLayout.module.css'

type Props = {
  roles: Array<'admin' | 'supervisor' | 'vendedor' | 'rrhh' | 'jdv' >
  branches: string[]
  heroBgUrl?: string
  heroHeightClass?: string
  heroExtraClassName?: string
  heroHasShadow?: boolean
  heroBottomOffsetClass?: string
  sectionClassName?: string
  containerClassName?: string
  table: React.ReactNode
  grid: React.ReactNode
  historyHref?: string
}

export default function CategoriasLayout({
  roles,
  branches,
  heroBgUrl = "/categorias.webp",
  heroHeightClass = "h-[350px]",
  heroExtraClassName = "",
  heroHasShadow = true,
  heroBottomOffsetClass = "translate-y-[50%]",
  sectionClassName = "mt-10 mb-24",
  containerClassName = "",
  table,
  grid,
  historyHref,
}: Props) {
  const search = useSearchParams()
  const snapshot = search.get('snapshot') === '1'
  const { loading, canAccessModule } = useModulePermissions()
  const v2Href = historyHref?.replace(/\/categorias\/historico$/, '/categorias-v2')
  return (
    <RequireAuth roles={roles} branches={branches}>
      <div
        className={[
          "hero relative w-full bg-cover bg-bottom",
          heroHeightClass,
          heroHasShadow ? "shadow-2xl" : "",
          heroExtraClassName,
        ].join(" ")}
        style={{ backgroundImage: `url('${heroBgUrl}')` }}
      >
        <div
          className={[
            "absolute bottom-0 left-1/2 -translate-x-1/2 z-10",
            heroBottomOffsetClass,
          ].join(" ")}
        >
          {table}
        </div>
      </div>

      <Container className={snapshot ? "" : "pb-12 sm:pb-20"}>
        <div className="mt-40 space-y-4">
          <section aria-labelledby="archive-title" className="flex flex-col gap-5 rounded-2xl border border-blue-200 bg-blue-50/70 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
            <div className="flex items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white text-blue-700 ring-1 ring-blue-200"><Info aria-hidden="true" className="h-6 w-6" /></span>
              <div><h1 id="archive-title" className="text-xl font-semibold tracking-tight text-slate-950 sm:text-2xl">Categorías V1 · Archivo histórico</h1><p className="mt-2 text-sm leading-relaxed text-slate-700 sm:text-base"><strong className="font-semibold">Los datos actuales se consultan en Categorías V2.</strong> Esta versión permanece disponible para consultar meses cerrados y analizar los históricos anteriores.</p>{!loading && !canAccessModule('branch_categories_v2') && <p className="mt-2 text-xs text-slate-500">El acceso a V2 depende de los permisos de tu cuenta.</p>}</div>
            </div>
            {!loading && v2Href && canAccessModule('branch_categories_v2') && <Link href={v2Href} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-medium text-white transition-colors duration-200 hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none">Ir a Categorías V2 <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>}
          </section>
        </div>
        <div className={styles.periodConsole}>
          <CategoriasFreezeDetector />
        </div>

        {historyHref ? (
          <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-[0_8px_24px_rgba(15,23,42,0.05)] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600">
                <History className="h-4 w-4" />
              </div>
              <p className="text-sm font-medium text-slate-600">
                Compará la evolución mensual por vendedor.
              </p>
            </div>

            <Link
              href={historyHref}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-medium text-white transition-colors duration-200 hover:bg-slate-800 motion-reduce:transition-none"
            >
              Analizar histórico
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : null}
      </Container>

      {snapshot && <section className={sectionClassName}>
        <Container className={containerClassName as any}>
          {grid}
        </Container>
      </section>}
    </RequireAuth>
  )
}
