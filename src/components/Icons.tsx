import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

function IconBase({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export const PlayIcon = (props: IconProps) => (
  <IconBase {...props}>
    <path d="m7 4 13 8L7 20z" />
  </IconBase>
);

export const PauseIcon = (props: IconProps) => (
  <IconBase {...props}>
    <path d="M8 5v14M16 5v14" />
  </IconBase>
);

export const BackIcon = (props: IconProps) => (
  <IconBase {...props}>
    <path d="M9 7 4 12l5 5M20 6v12M5 12h11" />
  </IconBase>
);

export const ForwardIcon = (props: IconProps) => (
  <IconBase {...props}>
    <path d="m15 7 5 5-5 5M4 6v12m15-6H8" />
  </IconBase>
);

export const FolderIcon = (props: IconProps) => (
  <IconBase {...props}>
    <path d="M3 7.5h7l2-2h9v13H3z" />
    <path d="M3 9h18" />
  </IconBase>
);

export const FileIcon = (props: IconProps) => (
  <IconBase {...props}>
    <path d="M6 3h8l4 4v14H6z" />
    <path d="M14 3v5h5M9 13h6M9 17h4" />
  </IconBase>
);

export const UploadIcon = (props: IconProps) => (
  <IconBase {...props}>
    <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5" />
    <path d="M5 14v6h14v-6" />
  </IconBase>
);

export const ExpandIcon = (props: IconProps) => (
  <IconBase {...props}>
    <path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5" />
  </IconBase>
);

export const CameraIcon = (props: IconProps) => (
  <IconBase {...props}>
    <path d="M4 8h4l1.5-2h5L16 8h4v11H4z" />
    <circle cx="12" cy="13.5" r="3.5" />
  </IconBase>
);

export const CrosshairIcon = (props: IconProps) => (
  <IconBase {...props}>
    <circle cx="12" cy="12" r="6" />
    <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
  </IconBase>
);

export const CloseIcon = (props: IconProps) => (
  <IconBase {...props}>
    <path d="m6 6 12 12M18 6 6 18" />
  </IconBase>
);

export const EditIcon = (props: IconProps) => (
  <IconBase {...props}>
    <path d="m4 20 4.2-1 10.6-10.6-3.2-3.2L5 15.8z" />
    <path d="m13.8 7 3.2 3.2M4 20h5" />
  </IconBase>
);

export const ChevronIcon = (props: IconProps) => (
  <IconBase {...props}>
    <path d="m8 10 4 4 4-4" />
  </IconBase>
);

export const RocketIcon = (props: IconProps) => (
  <IconBase {...props}>
    <path d="M14.5 4.5c2-2 5-1.5 5-1.5s.5 3-1.5 5l-5.5 5.5-4-4z" />
    <path d="m8.5 9.5-3.5 1-2 2 5 1.5M12.5 13.5l-1 3.5-2 2-1.5-5" />
    <circle cx="15.5" cy="6.5" r="1" />
    <path d="m6 18-2 2M8 17l-3 3" />
  </IconBase>
);

export const WarningIcon = (props: IconProps) => (
  <IconBase {...props}>
    <path d="M12 3 2.5 20h19z" />
    <path d="M12 9v5M12 17.5v.1" />
  </IconBase>
);
