import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Box, Button, Typography } from '@mui/material'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import {
  ADMIN_SETORES_ROUTE,
  ADMIN_TECNOLOGIA_ROUTE,
  adminSetorLabel,
  readAdminSetorTeste,
} from '@/utils/adminTeste'

const POS_KEY = 'acompsollemp.admin.banner-pos'
const MARGIN = 12

type BannerPos = { left: number; top: number }

function clampPos(pos: BannerPos, width: number, height: number): BannerPos {
  const maxLeft = Math.max(MARGIN, window.innerWidth - width - MARGIN)
  const maxTop = Math.max(MARGIN, window.innerHeight - height - MARGIN)
  return {
    left: Math.min(Math.max(MARGIN, pos.left), maxLeft),
    top: Math.min(Math.max(MARGIN, pos.top), maxTop),
  }
}

function readSavedPos(): BannerPos | null {
  if (typeof sessionStorage === 'undefined') return null
  try {
    const raw = sessionStorage.getItem(POS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as BannerPos
    if (typeof parsed.left !== 'number' || typeof parsed.top !== 'number') return null
    return parsed
  } catch {
    return null
  }
}

function savePos(pos: BannerPos) {
  if (typeof sessionStorage === 'undefined') return
  sessionStorage.setItem(POS_KEY, JSON.stringify(pos))
}

export function AdminTesteBanner() {
  const { adminTeste, adminVoltarEscolha, gestorUser, clinicaUser, ordenadorUser, financeiroUser } =
    useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const boxRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{
    pointerId: number
    offsetX: number
    offsetY: number
  } | null>(null)
  const [pos, setPos] = useState<BannerPos | null>(() => readSavedPos())
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    function onResize() {
      const el = boxRef.current
      if (!el) return
      setPos((current) => {
        if (!current) return current
        const next = clampPos(current, el.offsetWidth, el.offsetHeight)
        savePos(next)
        return next
      })
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  if (!adminTeste) return null
  if (
    location.pathname === ADMIN_SETORES_ROUTE ||
    location.pathname === ADMIN_TECNOLOGIA_ROUTE ||
    location.pathname === '/login'
  ) {
    return null
  }

  const setorUser = gestorUser ?? clinicaUser ?? ordenadorUser ?? financeiroUser
  const setor = readAdminSetorTeste() ?? (setorUser ? adminSetorLabel(setorUser.perfil) : 'setor')

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const target = event.target
    if (target instanceof Element && target.closest('button')) return
    const el = boxRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
    }
    el.setPointerCapture(event.pointerId)
    setDragging(true)
    setPos(clampPos({ left: rect.left, top: rect.top }, rect.width, rect.height))
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    const el = boxRef.current
    if (!drag || !el || drag.pointerId !== event.pointerId) return
    setPos(
      clampPos(
        {
          left: event.clientX - drag.offsetX,
          top: event.clientY - drag.offsetY,
        },
        el.offsetWidth,
        el.offsetHeight,
      ),
    )
  }

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    const el = boxRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragging(false)
    if (el?.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId)
    setPos((current) => {
      if (!current || !el) return current
      const next = clampPos(current, el.offsetWidth, el.offsetHeight)
      savePos(next)
      return next
    })
  }

  return (
    <Box
      ref={boxRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      sx={{
        position: 'fixed',
        left: pos ? pos.left : MARGIN,
        top: pos ? pos.top : 'auto',
        bottom: pos ? 'auto' : MARGIN,
        zIndex: 1400,
        display: 'flex',
        alignItems: 'center',
        width: 'fit-content',
        maxWidth: 'calc(100% - 24px)',
        gap: 1,
        px: 1.5,
        py: 0.75,
        borderRadius: 2,
        bgcolor: '#1D1D1F',
        color: '#fff',
        boxShadow: '0 4px 16px rgba(0,0,0,0.28)',
        cursor: dragging ? 'grabbing' : 'grab',
        touchAction: 'none',
        userSelect: 'none',
      }}
    >
      <Typography variant="body2" sx={{ color: '#fff' }}>
        Admin em teste · {setor}
      </Typography>
      <Button
        size="small"
        variant="outlined"
        onClick={() => {
          adminVoltarEscolha()
          navigate(ADMIN_SETORES_ROUTE)
        }}
        sx={{
          color: '#fff',
          borderColor: 'rgba(255,255,255,0.5)',
          textTransform: 'none',
          cursor: 'pointer',
        }}
      >
        Trocar setor
      </Button>
    </Box>
  )
}
