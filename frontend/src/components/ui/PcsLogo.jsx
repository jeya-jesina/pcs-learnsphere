import pcsLogoImg from '../../assets/pcs-logo.svg';

export function PcsLogo({ className = 'h-10 w-auto', inverted = false }) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <img
        src={pcsLogoImg}
        alt="Pavitha Consultancy Services — PCS LearnSphere"
        className={`${className} ${inverted ? 'brightness-0 invert' : ''}`}
      />
    </div>
  );
}
