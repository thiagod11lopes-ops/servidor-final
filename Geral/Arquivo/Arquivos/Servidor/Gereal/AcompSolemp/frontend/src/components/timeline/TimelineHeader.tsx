import { memo } from 'react'
import { motion } from 'framer-motion'
import { Clock3 } from 'lucide-react'
import type { TimelineHeaderModel } from './types'
import { TimelineStatus } from './TimelineStatus'
import { timelineTheme } from './theme'

interface TimelineHeaderProps {
  model: TimelineHeaderModel
}

export const TimelineHeader = memo(function TimelineHeader({ model }: TimelineHeaderProps) {
  return (
    <motion.header
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      style={{
        marginBottom: 8,
        paddingBottom: 8,
        borderBottom: `1px solid ${timelineTheme.border}`,
        display: 'flex',
        flexWrap: 'wrap',
        gap: 8,
        justifyContent: 'space-between',
        alignItems: 'center',
      }}
    >
      <div style={{ minWidth: 0 }}>
        <p
          style={{
            margin: 0,
            fontSize: '0.62rem',
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            fontWeight: 700,
            lineHeight: 1.2,
            color: timelineTheme.textSecondary,
          }}
        >
          Fluxo do processo
        </p>
        <h2
          style={{
            margin: '2px 0 0',
            fontSize: '1.05rem',
            fontWeight: 750,
            letterSpacing: '-0.02em',
            lineHeight: 1.15,
          }}
        >
          {model.numero}
        </h2>
        {model.subtitle && (
          <p
            style={{
              margin: '2px 0 0',
              fontSize: '0.75rem',
              lineHeight: 1.25,
              color: timelineTheme.textSecondary,
            }}
          >
            {model.subtitle}
          </p>
        )}
      </div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <TimelineStatus status={model.statusVariant} compact />
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontSize: '0.72rem',
            color: timelineTheme.textSecondary,
            padding: '3px 8px',
            borderRadius: 999,
            border: `1px solid ${timelineTheme.border}`,
            background: 'rgba(255,255,255,0.03)',
          }}
          title="Tempo total do processo"
        >
          <Clock3 size={12} />
          <span>{model.tempoTotal}</span>
        </div>
      </div>
    </motion.header>
  )
})
