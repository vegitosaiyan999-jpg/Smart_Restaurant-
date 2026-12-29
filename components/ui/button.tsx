import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-[background-color,color,box-shadow,transform,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 active:translate-y-px [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-[0_1px_1px_rgba(0,0,0,.08),inset_0_1px_0_rgba(255,255,255,.1)] hover:bg-forest-800",
        accent:
          "bg-accent text-accent-foreground shadow-[0_8px_20px_-8px_rgba(239,97,50,.6)] hover:bg-ember-600",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[#e5dccb]",
        outline:
          "border border-border bg-card text-foreground shadow-sm hover:border-forest-300 hover:bg-forest-50/60",
        ghost: "text-foreground hover:bg-forest-900/[0.06]",
        destructive:
          "bg-destructive text-destructive-foreground shadow-sm hover:bg-red-700",
        link: "h-auto px-0 py-0 text-primary underline-offset-4 hover:underline",
        light:
          "bg-cream text-forest-900 shadow-sm hover:bg-white",
      },
      size: {
        sm: "h-8 gap-1.5 rounded-lg px-3 text-xs",
        default: "h-10 px-4",
        lg: "h-12 rounded-2xl px-6 text-[15px]",
        icon: "h-10 w-10",
        iconSm: "h-8 w-8 rounded-lg",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";
