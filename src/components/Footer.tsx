import { Link } from "react-router"

import logo from "@/imports/1000323357.jpg"

const externalResources = [
  {
    label: "Maharashtra Scholarship Portal",
    href: "https://mahadbt2.maharashtra.gov.in/",
  },
  {
    label: "Mumbai University Admission Portal",
    href: "https://muugadmission.samarth.edu.in/index.php/site/login",
  },
  {
    label: "Mumbai University NEP Syllabus",
    href: "https://aams.uom.edu.in/",
  },
  {
    label: "ABC ID Generation",
    href: "https://accounts.digilocker.gov.in/v3/9c0d449105a75da347d153ab7952c1df8526ba409a66b3f263e2fae0a7517f0d--en",
  },
  {
    label: "Mumbai University Student Portal",
    href: "https://mu.samarth.edu.in/index.php/site/login",
  },
  {
    label: "NAAC Official Website",
    href: "https://naac.gov.in/index.php/en/",
  },
]

export default function Footer() {
  return (
    <footer
      style={{ backgroundColor: "#0d2444" }}
      className="text-slate-300 border-t-4 border-amber-500"
    >
      <div className="max-w-7xl mx-auto px-4 py-9 sm:py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8 lg:gap-10">
          {/* Column 1: College Emblem & Overview */}
          <div className="lg:col-span-1">
            <div className="flex items-center gap-3 mb-4">
              <img
                src={logo}
                alt="College Emblem"
                className="w-14 h-14 object-contain rounded-full bg-white p-1 flex-shrink-0 shadow img-hd"
              />
              <div>
                <p
                  className="text-[10px] uppercase font-bold tracking-wider"
                  style={{ color: "#f9a825" }}
                >
                  Shriram Education Society's
                </p>
                <span
                  className="text-white font-bold text-sm sm:text-base leading-tight block"
                  style={{ fontFamily: "Lora, Georgia, serif" }}
                >
                  Shri. Anandrao Pawar Mahavidyalaya
                </span>
              </div>
            </div>
            <p className="text-xs sm:text-sm leading-relaxed text-slate-400 mb-4">
              Arts, Commerce & Science Mahavidyalaya, Kanganewadi, Khend,
              Chiplun. Affiliated to University of Mumbai and Accredited by
              NAAC.
            </p>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-amber-300 text-xs font-semibold">
              <span>⭐</span> NAAC 'C' Grade Accredited
            </div>
          </div>

          {/* Column 2: Quick Links */}
          <div>
            <h4 className="text-white font-bold mb-4 text-xs sm:text-sm uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-2">
              <span className="text-amber-400">🔗</span> Quick Links
            </h4>
            <ul className="space-y-2.5 text-xs sm:text-sm">
              {[
                { to: "/", label: "Home Page" },

                { to: "/about", label: "About College" },

                { to: "/academics", label: "Academics" },

                { to: "/committee", label: "Committee" },

                { to: "/infrastructure", label: "Campus Infrastructure" },

                { to: "/gallery", label: "Gallery" },

                { to: "/notices", label: "Notice Board" },
              ].map(({ to, label }) => (
                <li key={to}>
                  <Link
                    to={to}
                    className="hover:text-amber-300 transition-colors flex items-center gap-1.5"
                  >
                    <span className="text-amber-400 text-xs">›</span>
                    <span>{label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 3: Academic Programs */}
          <div>
            <h4 className="text-white font-bold mb-4 text-xs sm:text-sm uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-2">
              <span className="text-amber-400">🎓</span> Academic Wings
            </h4>
            <ul className="space-y-2 text-xs sm:text-sm text-slate-400">
              <li className="font-semibold text-slate-200">
                Junior College (11th & 12th):
              </li>
              <li className="pl-3 text-xs">• Arts Stream</li>
              <li className="pl-3 text-xs">• Commerce Stream (with IT)</li>
              <li className="pl-3 text-xs">• Science Stream (with IT)</li>
              <li className="font-semibold text-slate-200 pt-2">
                Undergraduate Degree:
              </li>
              <li className="pl-3 text-xs">• Bachelor of Arts (B.A.)</li>
              <li className="pl-3 text-xs">• Bachelor of Commerce (B.Com)</li>
              <li className="pl-3 text-xs">• Bachelor of Science (B.Sc.)</li>
              <li className="pl-3 text-xs">• Professional Course</li>
            </ul>
          </div>

          {/* Column 4: Contact Info */}
          <div>
            <h4 className="text-white font-bold mb-4 text-xs sm:text-sm uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-2">
              <span className="text-amber-400">📍</span> Campus Address
            </h4>
            <address className="not-italic text-xs sm:text-sm text-slate-400 space-y-2.5">
              <p className="font-semibold text-slate-200">
                Kanganewadi, Khend, Chiplun
              </p>
              <p>Tal. Chiplun, Dist. Ratnagiri</p>
              <p>Maharashtra — 415 605</p>
              <div className="pt-2">
                <p className="text-xs text-slate-400">Email Inquiry:</p>
                <a
                  href="mailto:shriram.society@rediffmail.com"
                  className="text-amber-300 hover:text-amber-200 transition-colors break-all font-medium text-xs sm:text-sm"
                >
                  shriram.society@rediffmail.com
                </a>
              </div>
              <div className="pt-2"></div>
            </address>
          </div>
        </div>
        <section
          aria-labelledby="footer-resources-heading"
          className="mt-6 border-t border-white/10 pt-6 sm:mt-8 sm:pt-8"
        >
          <h4
            id="footer-resources-heading"
            className="mb-3 text-xs font-bold uppercase tracking-wider text-white sm:text-sm"
          >
            Student &amp; Institutional Resources
          </h4>
          <ul className="grid grid-cols-1 gap-x-6 gap-y-1 text-xs sm:text-sm md:grid-cols-2 lg:grid-cols-3">
            {externalResources.map(({ label, href }) => (
              <li key={href} className="min-w-0">
                <a
                  href={href}
                  className="flex min-h-11 items-center wrap-break-word rounded-sm py-2 transition-colors hover:text-amber-300 focus-visible:outline-2 focus-visible:outline-amber-300"
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Copyright Bar */}
      <div className="border-t border-white/10 bg-slate-950/40">
        <div className="max-w-7xl mx-auto px-4 py-4 flex flex-col sm:flex-row justify-between items-center gap-2 text-xs text-slate-400 text-center sm:text-left">
          <p>
            © {new Date().getFullYear()} Shriram Education Society's Shri.
            Anandrao Pawar College, Chiplun. All rights reserved.
          </p>
          <p className="text-amber-300 font-medium">
            Affiliated to University of Mumbai · NAAC Accredited
          </p>
        </div>
      </div>
    </footer>
  )
}
