interface AttackLogoProps {
  size?: 'sm' | 'md' | 'lg';
  tone?: 'light' | 'dark';
}

export function AttackLogo({ size = 'md', tone = 'dark' }: AttackLogoProps) {
  const wordmarkClass =
    size === 'lg'
      ? 'text-3xl sm:text-4xl'
      : size === 'sm'
        ? 'text-xl'
        : 'text-2xl';
  const subClass =
    size === 'lg'
      ? 'text-xs tracking-[0.28em]'
      : size === 'sm'
        ? 'text-[10px] tracking-[0.22em]'
        : 'text-[11px] tracking-[0.25em]';

  const primaryText = tone === 'light' ? 'text-white' : 'text-[#173B8F]';
  const secondaryText = tone === 'light' ? 'text-slate-200' : 'text-slate-700';

  return (
    <div className="inline-flex items-center select-none shrink-0">

      <div className="flex flex-col leading-none">
        <span
          className={`font-display font-extrabold italic uppercase tracking-tight whitespace-nowrap ${wordmarkClass} ${primaryText}`}
        >
          ATTACK
        </span>
        <span
          className={`font-display font-bold uppercase whitespace-nowrap mt-0.5 ${subClass} ${secondaryText}`}
        >
          BASKETBALL
        </span>
      </div>
    </div>
  );
}
