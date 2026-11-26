$ErrorActionPreference = 'Stop'
$Server = '10.6.168.230'
$cmd = Join-Path $env:TEMP 'acomp-install.cmd'
Invoke-WebRequest -Uri "http://$Server/acomp-ca/install.cmd" -OutFile $cmd -UseBasicParsing
Start-Process -FilePath $cmd -Wait
