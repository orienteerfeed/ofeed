import { cn } from '@/lib/utils';

interface RadioControlProps {
  className?: string;
}

// Shapes from the hand-drawn arena illustration
// (public/images/illustrations/2025_orienteerfeed_v03_radio jedno.svg),
// recoloured with theme tokens. Waves are listed inner to outer so the pulse
// travels outwards.
const WAVES = [
  'M87.7,77.6c4.1-6.1,6.3-13.3,6.3-20.7c0-20.5-16.7-37.2-37.2-37.2S19.6,36.4,19.6,56.9s2.1,14.1,6,20.2l0.8-0.5C22.6,70.7,20.6,64,20.6,57c0-19.9,16.2-36.2,36.2-36.2S93,37,93,57c0,20-2.1,14.2-6.1,20.2l0.8,0.6V77.6L87.7,77.6z',
  'M95.9,82.9c5.2-7.7,7.9-16.7,7.9-26.1c0-25.9-21.1-47-47-47s-47,21.1-47,47s2.6,17.9,7.5,25.5l0.8-0.5c-4.8-7.4-7.4-16.1-7.4-25c0-25.4,20.6-46,46-46s46,20.6,46,46c0,25.4-2.7,17.9-7.7,25.5l0.8,0.6H95.9L95.9,82.9z',
  'M113.6,56.8C113.6,25.5,88.1,0,56.8,0S0,25.5,0,56.8s3.1,21.6,9.1,30.8l0.8-0.5C4,78.1,1,67.6,1,56.8C1,26,26.1,1,56.8,1s55.8,25.1,55.8,55.8s-3.2,21.7-9.3,30.9l0.8,0.6c6.2-9.3,9.5-20.2,9.5-31.4l0,0L113.6,56.8z',
] as const;

const CONTROL =
  'M73.3,78.9l-1.4-30.6H58c-0.8-0.8,2.1-10.7-4.2-9.7v9.6l-12.5,1.5c0.2,6.7,2.3,13.4,1.5,20.2c-0.4,2.8-2.9,5.6-2.7,6.7c0.9,5.4,7.4,1.9,10.2,2.2c7.9,0.9,4.2,14.4,4.9,19.9l5.6,2.3C62.4,87.3,51.1,72.9,73.3,78.9L73.3,78.9L73.3,78.9z M48.3,69.2l-1.2-13.7c5.2-2.4,11-1.5,16.5-1.6L48.3,69.2L48.3,69.2L48.3,69.2z';

const WAVE_DELAYS = ['0ms', '350ms', '700ms'] as const;

/**
 * Radio control from the original OFeed illustration: a punching station
 * broadcasting to the arena. Decorative; the waves pulse outwards unless the
 * user prefers reduced motion.
 */
export function RadioControl({ className }: RadioControlProps) {
  return (
    <svg
      aria-hidden="true"
      data-testid="radio-control"
      viewBox="0 0 113.6 101"
      className={cn('h-16 w-[72px] text-ink-muted', className)}
    >
      {WAVES.map((d, index) => (
        <path
          key={d}
          d={d}
          className="fill-current motion-safe:animate-radio-wave"
          style={{ animationDelay: WAVE_DELAYS[index] }}
        />
      ))}
      {/* Orange half of the prism, visible through the drawing's cut-out. */}
      <path d="M48.3,69.2 47.1,55.5 63.6,53.9z" className="fill-closing" />
      <path d={CONTROL} className="fill-ink" />
    </svg>
  );
}
