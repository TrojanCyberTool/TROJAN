export type DependencyIssue = {
  packageName: string
  message: string
}

export type DependencyAuditReport = {
  packageName: string
  productionCount: number
  developmentCount: number
  optionalCount: number
  lockfilePackageCount: number | null
  issues: DependencyIssue[]
  dependencies: Array<{ name: string; specifier: string; lockedVersion: string | null }>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readDependencyMap(value: unknown, label: string): Record<string, string> {
  if (value === undefined) return {}
  if (!isRecord(value) || !Object.values(value).every(item => typeof item === 'string')) {
    throw new Error(`The package manifest has an invalid ${label} section.`)
  }
  return value as Record<string, string>
}

function readModernLockVersion(
  lockPackages: Record<string, unknown>,
  packageName: string,
): string | null {
  const entry = lockPackages[`node_modules/${packageName}`]
  return isRecord(entry) && typeof entry.version === 'string' ? entry.version : null
}

function readLegacyLockVersion(
  lockDependencies: Record<string, unknown>,
  packageName: string,
): string | null {
  const entry = lockDependencies[packageName]
  return isRecord(entry) && typeof entry.version === 'string' ? entry.version : null
}

export function auditNpmDependencies(
  manifestContents: string,
  lockfileContents: string | null,
): DependencyAuditReport {
  let manifest: unknown
  try {
    manifest = JSON.parse(manifestContents)
  } catch {
    throw new Error('Could not parse package.json as JSON.')
  }
  if (!isRecord(manifest)) throw new Error('package.json must contain a JSON object.')

  const production = readDependencyMap(manifest.dependencies, 'dependencies')
  const development = readDependencyMap(manifest.devDependencies, 'devDependencies')
  const optional = readDependencyMap(manifest.optionalDependencies, 'optionalDependencies')
  const entries = new Map<string, { specifier: string; kind: string }>()
  for (const [kind, dependencyMap] of [
    ['Production', production],
    ['Development', development],
    ['Optional', optional],
  ] as const) {
    for (const [name, specifier] of Object.entries(dependencyMap)) {
      entries.set(name, { specifier, kind })
    }
  }

  let lockPackages: Record<string, unknown> | null = null
  let legacyDependencies: Record<string, unknown> | null = null
  let lockfilePackageCount: number | null = null
  if (lockfileContents !== null) {
    let lockfile: unknown
    try {
      lockfile = JSON.parse(lockfileContents)
    } catch {
      throw new Error('Could not parse package-lock.json as JSON.')
    }
    if (!isRecord(lockfile)) throw new Error('package-lock.json must contain a JSON object.')
    if (lockfile.packages !== undefined) {
      if (!isRecord(lockfile.packages)) throw new Error('The package-lock packages section is invalid.')
      lockPackages = lockfile.packages
      lockfilePackageCount = Object.keys(lockPackages)
        .filter(path => path.startsWith('node_modules/')).length
    } else if (lockfile.dependencies !== undefined) {
      if (!isRecord(lockfile.dependencies)) throw new Error('The package-lock dependencies section is invalid.')
      legacyDependencies = lockfile.dependencies
      lockfilePackageCount = Object.keys(legacyDependencies).length
    } else {
      throw new Error('The selected package-lock.json has no package entries.')
    }
  }

  const issues: DependencyIssue[] = []
  const dependencies = [...entries.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, { specifier, kind }]) => {
      let lockedVersion: string | null = null
      if (lockPackages) lockedVersion = readModernLockVersion(lockPackages, name)
      else if (legacyDependencies) lockedVersion = readLegacyLockVersion(legacyDependencies, name)

      if (lockfileContents !== null && lockedVersion === null) {
        issues.push({ packageName: name, message: 'No matching direct dependency entry in the lockfile.' })
      } else if (/^\d+\.\d+\.\d+$/.test(specifier) && lockedVersion !== null && specifier !== lockedVersion) {
        issues.push({
          packageName: name,
          message: `Manifest pins ${specifier}, but the lockfile resolves ${lockedVersion}.`,
        })
      }

      return { name, specifier: `${kind}: ${specifier}`, lockedVersion }
    })

  return {
    packageName: typeof manifest.name === 'string' ? manifest.name : 'Unnamed project',
    productionCount: Object.keys(production).length,
    developmentCount: Object.keys(development).length,
    optionalCount: Object.keys(optional).length,
    lockfilePackageCount,
    issues,
    dependencies,
  }
}
