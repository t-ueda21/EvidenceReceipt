[CmdletBinding()]
param(
  [ValidateSet("all", "claude", "codex")]
  [string]$Target = "all",
  [string]$ExePath,
  [switch]$Force
)

$ErrorActionPreference = "Stop"
$repositoryRoot = Split-Path -Parent $PSScriptRoot
$assetName = "evidence-receipt-mcp-windows-x64.exe"
$repository = "t-ueda21/EvidenceReceipt"
$temporaryDirectory = $null

function Get-ReleaseExecutable {
  if ($ExePath) {
    $resolved = (Resolve-Path -LiteralPath $ExePath).Path
    if (-not (Test-Path -LiteralPath $resolved -PathType Leaf)) {
      throw "Executable was not found: $resolved"
    }
    return $resolved
  }

  $script:temporaryDirectory = Join-Path `
    ([System.IO.Path]::GetTempPath()) `
    ("evidence-receipt-" + [guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory -Path $script:temporaryDirectory | Out-Null
  $downloadPath = Join-Path $script:temporaryDirectory $assetName

  if (Get-Command gh -ErrorAction SilentlyContinue) {
    & gh release download --repo $repository --pattern $assetName `
      --dir $script:temporaryDirectory --clobber
    if ($LASTEXITCODE -ne 0) {
      throw "GitHub CLI could not download the latest release."
    }
    return $downloadPath
  }

  try {
    $release = Invoke-RestMethod `
      -Uri "https://api.github.com/repos/$repository/releases/latest"
    $asset = $release.assets | Where-Object { $_.name -eq $assetName } |
      Select-Object -First 1
    if (-not $asset) {
      throw "The latest release does not contain $assetName."
    }
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $downloadPath
    return $downloadPath
  }
  catch {
    throw "Could not download the release. For a private repository, install and authenticate GitHub CLI, or pass -ExePath. $($_.Exception.Message)"
  }
}

function Install-Skill {
  param(
    [string]$Label,
    [string]$Source,
    [string]$Destination
  )

  if (Test-Path -LiteralPath $Destination) {
    if (-not $Force) {
      throw "$Label skill already exists at $Destination. Re-run with -Force to replace it."
    }
    $resolvedDestination = [System.IO.Path]::GetFullPath($Destination)
    $resolvedUserHome = [System.IO.Path]::GetFullPath(
      [Environment]::GetFolderPath("UserProfile")
    )
    if (-not $resolvedDestination.StartsWith(
      $resolvedUserHome + [System.IO.Path]::DirectorySeparatorChar,
      [System.StringComparison]::OrdinalIgnoreCase
    )) {
      throw "Refusing to replace a skill outside the user profile: $resolvedDestination"
    }
    Remove-Item -LiteralPath $resolvedDestination -Recurse -Force
  }

  New-Item -ItemType Directory -Path (Split-Path -Parent $Destination) `
    -Force | Out-Null
  Copy-Item -LiteralPath $Source -Destination $Destination -Recurse
  Write-Host "Installed $Label skill: $Destination"
}

function Register-McpServer {
  param(
    [string]$CommandName,
    [scriptblock]$GetCommand,
    [scriptblock]$RemoveCommand,
    [scriptblock]$AddCommand
  )

  if (-not (Get-Command $CommandName -ErrorAction SilentlyContinue)) {
    throw "$CommandName was not found. Install it first, or choose the other target."
  }

  & $GetCommand *> $null
  $alreadyRegistered = $LASTEXITCODE -eq 0
  if ($alreadyRegistered -and -not $Force) {
    throw "MCP server 'evidence-receipt' already exists in $CommandName. Re-run with -Force to replace it."
  }
  if ($alreadyRegistered) {
    & $RemoveCommand
    if ($LASTEXITCODE -ne 0) {
      throw "Could not remove the existing MCP registration from $CommandName."
    }
  }

  & $AddCommand
  if ($LASTEXITCODE -ne 0) {
    throw "Could not register the MCP server in $CommandName."
  }
}

try {
  $sourceExecutable = Get-ReleaseExecutable
  $installDirectory = Join-Path `
    ([Environment]::GetFolderPath("LocalApplicationData")) `
    "EvidenceReceipt"
  New-Item -ItemType Directory -Path $installDirectory -Force | Out-Null
  $installedExecutable = Join-Path $installDirectory $assetName
  if ([System.IO.Path]::GetFullPath($sourceExecutable) -ne `
      [System.IO.Path]::GetFullPath($installedExecutable)) {
    Copy-Item -LiteralPath $sourceExecutable -Destination $installedExecutable -Force
  }
  Write-Host "Installed executable: $installedExecutable"

  $userHome = [Environment]::GetFolderPath("UserProfile")
  if ($Target -in @("all", "codex")) {
    Install-Skill `
      -Label "Codex" `
      -Source (Join-Path $repositoryRoot "integrations\codex\evidence-search") `
      -Destination (Join-Path $userHome ".agents\skills\evidence-search")
    Register-McpServer `
      -CommandName "codex" `
      -GetCommand { & codex mcp get evidence-receipt } `
      -RemoveCommand { & codex mcp remove evidence-receipt } `
      -AddCommand {
        & codex mcp add evidence-receipt -- $installedExecutable --mcp
      }
  }

  if ($Target -in @("all", "claude")) {
    Install-Skill `
      -Label "Claude Code" `
      -Source (Join-Path $repositoryRoot "integrations\claude\evidence-search") `
      -Destination (Join-Path $userHome ".claude\skills\evidence-search")
    Register-McpServer `
      -CommandName "claude" `
      -GetCommand { & claude mcp get evidence-receipt } `
      -RemoveCommand { & claude mcp remove --scope user evidence-receipt } `
      -AddCommand {
        & claude mcp add --transport stdio --scope user `
          evidence-receipt -- $installedExecutable --mcp
      }
  }

  Write-Host "EvidenceReceipt setup is complete. Restart the selected host before use."
}
finally {
  if ($temporaryDirectory) {
    $resolvedTemporary = [System.IO.Path]::GetFullPath($temporaryDirectory)
    $systemTemporary = [System.IO.Path]::GetFullPath(
      [System.IO.Path]::GetTempPath()
    )
    if ($resolvedTemporary.StartsWith(
      $systemTemporary,
      [System.StringComparison]::OrdinalIgnoreCase
    )) {
      Remove-Item -LiteralPath $resolvedTemporary -Recurse -Force `
        -ErrorAction SilentlyContinue
    }
  }
}
