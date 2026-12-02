"use client"

import dynamic from "next/dynamic"

// Not linked from anywhere in the app — a direct-URL preview so the new RC card style can be
// checked on the live site before it's wired into the format picker / download buttons.
const NewRcStyleTemplate = dynamic(() => import("@/components/rc-new-style"), { ssr: false })

const SAMPLE_DATA = {
  registrationNumber: "TN30DY8312",
  ownerName: "M.GUNASEKARAN",
  sonWifeDaughterOf: "MARIYAPPAN",
  chassisNumber: "MBHHW8135SLB48670",
  engineNumber: "K12NP4809327",
  maker: "MARUTI SUZUKI INDIA LTD",
  model: "BALENO ZETA",
  registrationDate: "2026-01-14",
  taxValidUpto: "2041-01-13",
  registrationValidity: "2041-01-13",
  vehicleClass: "LMV",
  fuelType: "PETROL(E20)",
  emissionNorms: "BHARAT STAGE VI",
  color: "BLUISH BLACK",
  bodyType: "RIGID",
  seatingCapacity: "5",
  financier: "NA",
  unladenWeight: "950",
  cubicCapacity: "1197",
  horsePower: "",
  wheelBase: "2520",
  manufacturingDate: "2025-11",
  cylinders: "4",
  registrationAuthority: "OMALURE UO, Tamil Nadu",
  address: "SALEM, 636455",
}

// Long values (address, maker, model, authority) to check fitting and wrapping.
const LONG_SAMPLE = {
  registrationNumber: "TN07AL2886",
  ownerName: "VIGNESH S",
  sonWifeDaughterOf: "",
  chassisNumber: "MAKGD851A7N336495",
  engineNumber: "L15A30102295",
  maker: "HONDA CARS INDIA LTD",
  model: "HONDACITYZXEXIMT",
  registrationDate: "2007-01-22",
  registrationValidity: "2030-01-09",
  vehicleClass: "LMV",
  fuelType: "PETROL",
  emissionNorms: "BHARAT STAGE II",
  color: "ALABASTERSILVER",
  bodyType: "SALOON",
  seatingCapacity: "5",
  financier: "NA",
  unladenWeight: "1055",
  cubicCapacity: "",
  horsePower: "",
  wheelBase: "2500",
  manufacturingDate: "2007-01",
  cylinders: "4",
  registrationAuthority: "COIMBATORE (CENTRAL) RTO, Tamil Nadu",
  address: "NO 60 KALIYAMMAN KOVIL STREET, SAIBABA COLONY, KK PUDUR, Coimbatore-641038",
}

const VirtualRcTemplate = dynamic(() => import("@/components/virtual-rc"), { ssr: false })

// mParivahan Virtual RC with the validity rows (insurance, fitness, PUC) that Surepass rc-full returns.
const MPARIVAHAN_SAMPLE = {
  ...SAMPLE_DATA,
  fatherName: "MARIYAPPAN",
  insuranceCompany: "Bajaj Allianz General Insurance Co. Ltd.",
  insurancePolicyNumber: "OG-26-1801-1801-00012345",
  insuranceValidUpto: "2027-01-13",
  fitnessValidUpto: "2041-01-13",
  puccNumber: "TN0330001234",
  puccValidUpto: "2027-01-13",
  grossVehicleWeight: "1410",
}

// Goods vehicle: the blue badge should read "T" instead of "NT".
const TRANSPORT_SAMPLE = { ...SAMPLE_DATA, registrationNumber: "TN30BD9259", vehicleClass: "LGV", bodyType: "OPEN BODY", grossVehicleWeight: "2490" }

const RCDocumentTemplate = dynamic(() => import("@/components/rc-document-template").then((m) => m.RCDocumentTemplate), {
  ssr: false,
})

export default function RcStylePreviewPage() {
  return (
    <div style={{ padding: 24, background: "#f1f5f9", minHeight: "100vh" }}>
      <p style={{ fontFamily: "sans-serif", fontSize: 13, color: "#64748b", marginBottom: 16 }}>
        Internal preview — new third RC card style, not yet linked anywhere in the app.
      </p>
      <div style={{ overflowX: "auto" }}>
        <NewRcStyleTemplate data={SAMPLE_DATA} id="preview" width={1204} />
      </div>
      <div style={{ overflowX: "auto", marginTop: 24 }}>
        <NewRcStyleTemplate data={LONG_SAMPLE} id="preview-long" width={1204} />
      </div>
      <div style={{ overflowX: "auto", marginTop: 24 }}>
        <NewRcStyleTemplate data={TRANSPORT_SAMPLE} id="preview-transport" width={1204} />
      </div>
      <div style={{ marginTop: 24, display: "flex", gap: 16, flexWrap: "wrap" }} id="preview-chip-transport">
        <RCDocumentTemplate data={TRANSPORT_SAMPLE} side="front" />
        <RCDocumentTemplate data={TRANSPORT_SAMPLE} side="back" />
      </div>
      <div style={{ marginTop: 24 }} id="preview-mparivahan">
        <VirtualRcTemplate data={MPARIVAHAN_SAMPLE} width={600} />
      </div>
    </div>
  )
}
