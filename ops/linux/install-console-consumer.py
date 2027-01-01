#!/usr/bin/python3
"""Install a separately scoped, loopback-only Browser MCP domain service.
No browser, tunnel, facade, Console deployment, or mutation activation here.
"""
import argparse,hashlib,json,os,pathlib,pwd,grp,re,secrets,shutil,stat,subprocess,tempfile,tarfile
P=pathlib.Path
def need(ok,msg):
    if not ok: raise ValueError(msg)
def sha(p):
    with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def protected(p):
    need(p.is_absolute() and p.resolve(strict=True)==p,"NONCANONICAL_PATH")
    for q in (p,*p.parents):
        s=q.lstat()
        need(s.st_uid==0 and not s.st_mode&0o022 and not stat.S_ISLNK(s.st_mode),"PATH_CUSTODY")
def command(*args):
    subprocess.run(args,check=True,stdout=subprocess.DEVNULL)
def write(p,data,mode,uid=0,gid=0):
    fd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,mode)
    with os.fdopen(fd,"wb") as f:f.write(data);os.fchown(f.fileno(),uid,gid);os.fchmod(f.fileno(),mode)
def plan(m):
    keys={"siteId","hostname","runtimeRoot","configRoot","nodeExecutable","serviceUser","listenPort","consoleEndpoint"}
    need(set(m)==keys,"SITE_SHAPE")
    need(re.fullmatch(r"[a-zA-Z0-9._:-]{1,120}",m["siteId"]) is not None and re.fullmatch(r"[a-zA-Z0-9.-]{1,253}",m["hostname"]) is not None,"SITE_ID")
    need(re.fullmatch(r"[a-z][a-z0-9-]{2,30}",m["serviceUser"]) is not None,"SERVICE_USER")
    need(m["serviceUser"] not in ("root","ubuntu","alex","console-mcp","loop-mcp"),"SERVICE_IDENTITY")
    for k,prefix in (("runtimeRoot","/opt/"),("configRoot","/etc/"),("nodeExecutable","/opt/")):
        v=m[k];need(v.startswith(prefix) and P(v).is_absolute() and str(P(v))==v and ".." not in P(v).parts and re.fullmatch(r"/[A-Za-z0-9._/-]+",v),"SITE_ROOT")
    p=m["listenPort"];need(type(p) is int and 1024<=p<=65535,"SITE_PORT")
    x=re.fullmatch(r"http://127\.0\.0\.1:(\d{4,5})/mcp",m["consoleEndpoint"])
    need(x is not None and 1024<=int(x[1])<=65535 and int(x[1]) not in (3333,3334,3335,3336,3337,p),"CONSOLE_ENDPOINT")
    cfg={"profile":"console-consumer","siteId":m["siteId"],"hostname":m["hostname"],"listenPort":p,
         "ingressCredentialFile":m["configRoot"]+"/ingress-token","consoleCredentialFile":m["configRoot"]+"/console-atomic-token","consoleEndpoint":m["consoleEndpoint"]}
    unit=f"""[Unit]
Description=Browser MCP domain consumer (read-only)
After=console-mcp.service
[Service]
Type=simple
User={m["serviceUser"]}
Group={m["serviceUser"]}
WorkingDirectory={m["runtimeRoot"]}
ExecStart={m["nodeExecutable"]} {m["runtimeRoot"]}/mcp-server/src/console-consumer-service.mjs {m["configRoot"]}/site.json
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
PrivateIPC=yes
ProtectProc=invisible
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
CapabilityBoundingSet=
AmbientCapabilities=
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
UMask=0077
Restart=on-failure
RestartSec=3
[Install]
WantedBy=multi-user.target
"""
    return cfg,unit
def unpack(archive,dest):
    with tarfile.open(archive,"r:*") as t:
        members=t.getmembers()
        need(0<len(members)<50000 and sum(i.size for i in members)<500*1024*1024,"ARCHIVE_BOUND")
        names=set()
        for i in members:
            name=i.name.rstrip("/")
            need(name and name not in names and (name.startswith("mcp-server/") or name=="mcp-server"),"ARCHIVE_PATH")
            need(not P(name).is_absolute() and ".." not in P(name).parts and not i.isdev() and not i.islnk() and not i.mode&0o7000,"ARCHIVE_MEMBER")
            names.add(name)
        required={"mcp-server/src/console-consumer-service.mjs","mcp-server/src/web-domain-tool-definitions.cjs","mcp-server/src/capability-contract.js","mcp-server/node_modules/@modelcontextprotocol/sdk/package.json","mcp-server/node_modules/zod/package.json"}
        need(required<=names,"ARCHIVE_INCOMPLETE")
        t.extractall(dest,filter="data")
    for dirpath,dirs,files in os.walk(dest,followlinks=False):
        for name in dirs+files:
            p=P(dirpath)/name
            if p.is_symlink():
                need(p.resolve(strict=True).is_relative_to(dest),"ARCHIVE_LINK_ESCAPE")
                os.lchown(p,0,0)
            else:
                os.chown(p,0,0)
                os.chmod(p,0o755 if p.is_dir() or p.stat().st_mode&0o111 else 0o644)
def main():
    a=argparse.ArgumentParser()
    for arg in ("manifest","archive","archive-sha256","source-commit","console-credential"):a.add_argument("--"+arg,required=True)
    ns=a.parse_args();need(os.geteuid()==0,"ROOT_OPERATOR_REQUIRED")
    manifest,archive,credential=map(P,(ns.manifest,ns.archive,ns.console_credential))
    for p in (manifest,archive,credential):protected(p)
    need(re.fullmatch(r"[a-f0-9]{40}",ns.source_commit) and sha(archive)==ns.archive_sha256,"ARCHIVE_PIN")
    m=json.loads(manifest.read_bytes());cfg,unit=plan(m)
    need(m["hostname"]==os.uname().nodename,"HOST_IDENTITY")
    runtime,config,node=map(P,(m["runtimeRoot"],m["configRoot"],m["nodeExecutable"]))
    for p in (runtime.parent,config.parent,node):protected(p)
    unitpath=P("/etc/systemd/system/browser-mcp-consumer.service")
    need(not any(p.exists() or p.is_symlink() for p in (runtime,config,unitpath)),"NOT_FRESH")
    s=credential.lstat();need(s.st_uid==0 and s.st_nlink==1 and (s.st_mode&0o777) in (0o400,0o600),"CONSOLE_CREDENTIAL_CUSTODY")
    raw=credential.read_bytes();need(re.fullmatch(rb"[a-f0-9]{64}\n?",raw) is not None,"CONSOLE_CREDENTIAL_FORMAT")
    try:pwd.getpwnam(m["serviceUser"]);raise ValueError("SERVICE_ACCOUNT_EXISTS")
    except KeyError:pass
    subprocess.run(["/usr/bin/systemd-sysusers","-"],input=f'u {m["serviceUser"]} - "Browser MCP consumer" /nonexistent /usr/sbin/nologin\n'.encode(),check=True)
    u=pwd.getpwnam(m["serviceUser"]);need(u.pw_uid!=0 and u.pw_gid==grp.getgrnam(m["serviceUser"]).gr_gid,"SERVICE_IDENTITY")
    stage=P(tempfile.mkdtemp(prefix=".browser-native-",dir=runtime.parent));created=[]
    try:
        unpack(archive,stage);os.chmod(stage,0o755)
        stage.rename(runtime);created.append(runtime)
        config.mkdir(mode=0o750);os.chown(config,0,u.pw_gid);os.chmod(config,0o750);created.append(config)
        need((config.stat().st_mode&0o777)==0o750,"SERVICE_CONFIG_TRAVERSE")
        write(config/"site.json",(json.dumps(cfg,indent=2)+"\n").encode(),0o640,0,u.pw_gid)
        write(config/"console-atomic-token",raw,0o400,u.pw_uid,u.pw_gid)
        write(config/"ingress-token",(secrets.token_hex(32)+"\n").encode(),0o400,u.pw_uid,u.pw_gid)
        write(unitpath,unit.encode(),0o644);created.append(unitpath)
        command("/usr/bin/systemd-analyze","verify",str(unitpath));command("/usr/bin/systemctl","daemon-reload")
        contract={n:sha(runtime/"mcp-server/src"/n) for n in ("web-domain-tool-definitions.cjs","capability-contract.js")}
        write(config/"installation-receipt.json",(json.dumps({"source_commit":ns.source_commit,"archive_sha256":ns.archive_sha256,"contracts":contract,"activated":False,"mutation_authorized":False},indent=2)+"\n").encode(),0o600)
        print(json.dumps({"status":"BROWSER_CONSUMER_PREPARED","contracts":contract,"activated":False,"mutation_authorized":False}))
    except Exception:
        for p in reversed(created):
            if p.is_dir():shutil.rmtree(p)
            else:p.unlink()
        command("/usr/bin/systemctl","daemon-reload")
        raise
    finally:
        if stage.exists():shutil.rmtree(stage)
if __name__=="__main__":main()
