const STREAKS = [
  { left: '12%', width: '160px', opacity: 0.14, delay: '0s' },
  { left: '28%', width: '90px', opacity: 0.1, delay: '0.4s' },
  { left: '48%', width: '210px', opacity: 0.16, delay: '0.8s' },
  { left: '68%', width: '110px', opacity: 0.11, delay: '1.2s' },
  { left: '84%', width: '140px', opacity: 0.13, delay: '1.6s' },
]

export default function DarkGradientBg({ children, className = '' }) {
  return (
    <div
      className={`relative min-h-screen w-full overflow-x-hidden bg-black text-ink ${className}`}
      style={{
        backgroundImage:
          'radial-gradient(ellipse 85% 60% at 50% 0%, rgb(46, 46, 46) 0%, rgb(16, 16, 16) 55%, rgb(0, 0, 0) 100%)',
      }}
    >
      {/* Radial highlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% -10%, rgba(234, 163, 60, 0.16) 0%, rgba(234, 163, 60, 0.04) 35%, transparent 65%)',
        }}
      />

      {/* 5 skewed fading cyan streaks */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        style={{
          maskImage: 'linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,0.6) 45%, rgba(0,0,0,0) 85%)',
          WebkitMaskImage:
            'linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,0.6) 45%, rgba(0,0,0,0) 85%)',
        }}
      >
        {STREAKS.map((streak, i) => (
          <div
            key={i}
            className="absolute -top-24 h-[120vh]"
            style={{
              left: streak.left,
              width: streak.width,
              opacity: streak.opacity,
              transform: 'skewX(45deg)',
              backgroundImage:
                'linear-gradient(180deg, rgb(234, 163, 60) 0%, rgba(234, 163, 60, 0.35) 38%, rgba(234, 163, 60, 0) 100%)',
              filter: 'blur(24px)',
            }}
          />
        ))}
      </div>

      {/* Dot pattern overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 opacity-35"
        style={{
          backgroundImage: 'radial-gradient(rgba(255, 255, 255, 0.16) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
          maskImage: 'radial-gradient(ellipse 80% 70% at 50% 25%, black 20%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse 80% 70% at 50% 25%, black 20%, transparent 100%)',
        }}
      />

      {/* Foreground content */}
      <div className="relative z-10 flex min-h-screen flex-col">{children}</div>
    </div>
  )
}
