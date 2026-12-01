import pcsLogoImg from '../../assets/pcs-logo.jpg';

export function PcsLogo({ className = 'h-10 w-auto' }) {
  return (
    <div className="inline-flex items-center select-none">
      <img
        src={pcsLogoImg}
        alt="PCS Software Solutions — PCS LearnSphere"
        className={`${className} object-contain`}
      />
    </div>
  );
}
