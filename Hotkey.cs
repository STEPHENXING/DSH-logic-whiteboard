using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Windows.Automation;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

internal sealed class BoardKey : Form {
    [DllImport("user32.dll",SetLastError=true)] static extern bool RegisterHotKey(IntPtr h,int id,uint modifiers,uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h,int id);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h,uint flag);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] static extern int GetMessageTime();
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access,bool inherit,int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr p,int flags,StringBuilder path,ref int len);
    const string Uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
    // UIAutomationClient.h, IUnknown vtable order. Framework's managed
    // AutomationProperty registry does not include all modern ARIA properties.
    [ComImport,Guid("30cbe57d-d9d0-452a-ab13-7ac5ac4825ee"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface UI {
        [return:MarshalAs(UnmanagedType.Bool)]bool Equal(Node a,Node b);void Skip1();void Skip2();Node FromHandle(IntPtr window);
        void Skip4();void Skip5();void Skip6();void Skip7();void Skip8();void Skip9();void Skip10();
        Walker ControlWalker();
        void Skip12();void Skip13();void Skip14();void Skip15();void Skip16();void Skip17();void Skip18();void Skip19();
        Filter Match(int prop,[MarshalAs(UnmanagedType.Struct)]object value);
        void Skip21();void Skip22();void Skip23();void Skip24();
        Filter Either(Filter a,Filter b);
    }
    [ComImport,Guid("d22108aa-8ac5-49a5-837b-37bbb3d7591e"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface Node {
        void Skip0();void Skip1();void Skip2();Nodes Find(int scope,Filter condition);
        void Skip4();void Skip5();void Skip6();
        [return:MarshalAs(UnmanagedType.Struct)]object Get(int property);
    }
    [ComImport,Guid("14314595-b4bc-4055-95f2-58f2e42c9855"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface Nodes {int Count();Node At(int i);}
    [ComImport,Guid("352ffba8-0973-437c-a61f-f64cafd81df9"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface Filter {}
    [ComImport,Guid("4042c624-389c-4afc-a630-9df854a541fc"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface Walker {Node Parent(Node element);}
    internal static UI AutomationClient(){
        return (UI)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("ff48dba4-60ef-4201-aa87-54103eef594e")));
    }
    delegate bool WindowCallback(IntPtr w,IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowCallback callback,IntPtr data);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr w);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr w,int index);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w,out RECT rect);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr w,uint attr,out int value,int size);
    struct RECT{public int left,top,right,bottom;}
    static bool OnlyCodexWindow(IntPtr hwnd,int pid){
        if(!IsWindowEnabled(hwnd)||GetForegroundWindow()!=hwnd)return false;
        bool found=false;
        bool ok=EnumWindows((w,arg)=>{
            int hidden;RECT r;
            if(!IsWindowVisible(w)||IsIconic(w)||!GetWindowRect(w,out r)||r.right<=r.left||r.bottom<=r.top||
              (DwmGetWindowAttribute(w,14,out hidden,4)==0&&hidden!=0))return true;
            IntPtr owner=GetWindow(w,4);
            if(owner==hwnd)return false;
            if(owner!=IntPtr.Zero||(GetWindowLong(w,-20)&0x80)!=0)return true;
            if(w==hwnd){found=true;return true;}
            int other;GetWindowThreadProcessId(w,out other);
            return other!=pid&&Client(w,out other)!="codex";
        },IntPtr.Zero);
        return ok&&found;
    }
    internal static bool SameTitle(string name,string title){
        if(String.IsNullOrWhiteSpace(name)||String.IsNullOrWhiteSpace(title))return false;
        var s=Regex.Replace(name.Normalize().Trim(),@"\s+"," ");
        if(s==title)return true;
        foreach(var sep in new[]{" - "," — "," · "," | "," – "})
            foreach(var app in new[]{"ChatGPT","Codex"})
                if(s==app+sep+title||s==title+sep+app)return true;
        return false;
    }
    internal static bool CurrentPage(string aria){
        return aria!=null&&Regex.IsMatch(aria,@"(?:^|;)\s*(?:aria-)?current=page\s*(?:;|$)");
    }
    internal static bool DialogRole(string role){return role=="dialog"||role=="alertdialog";}
    static bool Visible(Node n){return Object.Equals(n.Get(30022),false);}
    static bool MainControl(UI ui,Node el,Node doc){
        var pos=el.Get(30001) as double[];
        int type=(int)el.Get(30003);
        string role=el.Get(30101) as string;
        bool row=(type==50000||type==50005)&&CurrentPage(el.Get(30102) as string);
        bool heading=role=="heading"||role=="banner"||type==50034||type==50037;
        bool sidebar=false;
        var walker=ui.ControlWalker();
        for(int i=0;i<36;i++){
            var parent=walker.Parent(el);if(parent==null)return false;
            if(ui.Equal(parent,doc))break;
            int kind=(int)parent.Get(30003);string parentRole=parent.Get(30101) as string;
            if(DialogRole(parentRole)||parentRole=="article"||parentRole=="log"||kind==50030)return false;
            if(kind==50021||kind==50034||kind==50037||parentRole=="toolbar"||parentRole=="banner"||parentRole=="heading")heading=true;
            if(kind==50008||kind==50007||parentRole=="search"||parentRole=="navigation"||parentRole=="listitem"||
               Object.Equals(parent.Get(30157),80003))sidebar=true;
            el=parent;
            if(i==35)return false;
        }
        if(row)return true;
        if(sidebar)return false;
        var box=doc.Get(30001) as double[];
        if(pos==null||box==null||pos.Length!=4||box.Length!=4||pos[2]<=0||pos[3]<=0)return false;
        // Exclude conversation body, ordinary sidebar labels and search results.
        double delta=pos[1]-box[1];
        return delta>=0&&delta<=Math.Min(box[3]*.12,110)&&
            (heading||(type==50000||type==50020)&&pos[0]>box[0]+Math.Max(230,box[2]*.16)&&delta<=56);
    }
    internal static bool VerifyWindow(IntPtr hwnd,int pid,string title,out string stage){
        stage="窗口不唯一或焦点已变化";
        if(!OnlyCodexWindow(hwnd,pid))return false;
        stage="页面有弹窗";
        var ui=AutomationClient();var root=ui.FromHandle(hwnd);
        var block=ui.Either(ui.Match(30174,true),ui.Either(ui.Match(30101,"dialog"),ui.Match(30101,"alertdialog")));
        var dialogs=root.Find(4,block);
        if(dialogs.Count()>10)return false;
        for(int i=0;i<dialogs.Count();i++)if(Visible(dialogs.At(i)))return false;
        stage="主文档不唯一";
        var docs=root.Find(4,ui.Match(30003,50030));Node doc=null;
        if(docs.Count()>16)return false;
        for(int i=0;i<docs.Count();i++){
            var d=docs.At(i);if(!Visible(d))continue;
            var walker=ui.ControlWalker();bool nested=false;
            for(int j=0;j<36;j++){
                var p=walker.Parent(d);if(p==null)return false;
                if((int)p.Get(30003)==50030){nested=true;break;}
                if((int)p.Get(30003)==50032||ui.Equal(p,root))break;
                if(j==35)return false;
                d=p;
            }
            if(nested)continue;
            if(doc!=null)return false;
            doc=docs.At(i);
        }
        if(doc==null)return false;
        stage="当前页面不是本机会话";
        string url=doc.Get(30045) as string;
        if(!String.IsNullOrEmpty(url)&&!Regex.IsMatch(url,@"\Aapp://(?:-|localhost)/(?:index\.html)?(?:\?[^#]*)?(?:#/?)?\z"))return false;
        stage="标题与当前会话不符";
        if(SameTitle(root.Get(30005) as string,title)||SameTitle(doc.Get(30005) as string,title))return true;
        var hits=doc.Find(4,ui.Match(30005,title));
        if(hits.Count()>32)return false;
        if(hits.Count()>0)stage="未定位到主区标题";
        for(int i=0;i<hits.Count();i++){
            var el=hits.At(i);
            if(Visible(el)&&MainControl(ui,el,doc))return true;
        }
        return false;
    }
    internal static bool Frame(string line,out string[] parts,out string text){
        parts=null;text=null;
        if(String.IsNullOrEmpty(line)||line.Length>2048)return false;
        var words=line.Split(' ');
        bool verify=words[0]=="VERIFY";
        if((!verify&&words[0]!="RESULT")||words.Length!=(verify?3:4)||!Regex.IsMatch(words[1],@"\A"+Uuid+@"\z"))return false;
        try{text=new UTF8Encoding(false,true).GetString(Convert.FromBase64String(words[words.Length-1]));}
        catch(ArgumentException){return false;}catch(FormatException){return false;}
        if(String.IsNullOrWhiteSpace(text)||text.Length>160)return false;
        parts=words;return true;
    }
    string waiting;
    IntPtr origin;
    int originPid;
    void Verify(string id,string title){
        if(id!=request||id!=waiting||sent)return;
        waiting=null;
        IntPtr hwnd=origin;int pid=originPid;
        ThreadPool.QueueUserWorkItem(_=>{
            bool match=false,second=false;
            string stage="无法核对当前会话";
            try{
                match=VerifyWindow(hwnd,pid,title,out stage);
                if(match){Thread.Sleep(80);second=VerifyWindow(hwnd,pid,title,out stage);}
            }catch{stage="无法读取窗口控件";}
            BeginInvoke((Action)(()=>{
                if(request!=id)return;
                int active;
                if(!match||!second||GetForegroundWindow()!=hwnd||Client(hwnd,out active)!="codex"||
                   active!=pid||(DateTime.UtcNow-started).TotalSeconds>8){
                    Console.WriteLine("ERROR "+id+" mismatch");
                    Complete(id,"Codex "+(second?"焦点变更或超时":stage)+"，未登记。可单独输入「登记白板」。");
                }else{sent=true;Console.WriteLine("CONFIRM "+id);}
            }));
        });
    }
    static string Client(IntPtr hwnd,out int pid){
        GetWindowThreadProcessId(hwnd,out pid);
        IntPtr ph=OpenProcess(0x1000,false,pid);
        if(ph==IntPtr.Zero)return null;
        try {
            int n=2048;var name=new StringBuilder(n);
            if(!QueryFullProcessImageName(ph,0,name,ref n))return null;
            var p=name.ToString();
            if(Regex.IsMatch(p,@"(?i)\\(?:OpenAI\.Codex[^\\]*\\app|Codex)\\(?:ChatGPT|Codex)\.exe$"))return "codex";
            if(Regex.IsMatch(p,@"(?i)\\(?:AnthropicClaude|Claude)[^\\]*\\(?:app-[^\\]+\\)?claude\.exe$"))return "claude";
            if(Regex.IsMatch(p,@"(?i)\\Antigravity(?:[^\\]*)\\Antigravity\.exe$"))return "agy";
            return null;
        } finally{CloseHandle(ph);}
    }
    internal static string Key(string provider,string url){
        if(url==null||url.Length>2048)return null;
        string route;
        switch(provider){
            case "agy": route=@"http://127\.0\.0\.1:[0-9]{1,5}/c/";break;
            case "claude": route=@"app://localhost/epitaxy/local_";break;
            case "codex":
                if(url.IndexOf("hostId=",StringComparison.OrdinalIgnoreCase)>=0)return null;
                route=@"(?:app://(?:-|localhost)/(?:(?:index\.html)?(?:\?[^#]*)?#/)?|https://chatgpt\.com/codex/)local/";break;
            default:return null;
        }
        Match m=Regex.Match(url,@"\A"+route+"("+Uuid+@")/?(?:[?][^#\s]*)?\z");
        return m.Success?provider+":"+m.Groups[1].Value:null;
    }
    // Ignore sidebar links and message text. Only a visible top-level document
    // or a webview immediately inside the application's shell is eligible.
    static string Read(IntPtr hwnd,string provider){
        var root=AutomationElement.FromHandle(hwnd);
        var cond=new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Document);
        var docs=root.FindAll(TreeScope.Descendants,cond);
        if(docs.Count>16)throw new InvalidOperationException();
        string result=null;
        foreach(AutomationElement d in docs){
            if(d.Current.IsOffscreen||d.Current.BoundingRectangle.IsEmpty)continue;
            string key=Key(provider,d.GetCurrentPropertyValue(ValuePattern.ValueProperty,true) as string);
            if(key==null)continue;
            var walker=TreeWalker.ControlViewWalker;
            AutomationElement a=d;
            int wrappers=0;
            for(int i=0;i<40;i++){
                a=walker.GetParent(a);
                if(a==null||Automation.Compare(a,root))break;
                if(a.Current.ControlType!=ControlType.Document)continue;
                string url=a.GetCurrentPropertyValue(ValuePattern.ValueProperty,true) as string;
                if(++wrappers>1||url==null||!(provider=="agy"&&url.StartsWith("data:text/html,")||
                    provider=="claude"&&url.StartsWith("file:///")&&url.Contains("/main_window/")))throw new InvalidOperationException();
            }
            if(a==null||!Automation.Compare(a,root)||result!=null)throw new InvalidOperationException();
            result=key;
        }
        return result;
    }
    readonly System.Windows.Forms.Timer hideLater=new System.Windows.Forms.Timer{Interval=4500};
    readonly System.Windows.Forms.Timer watch=new System.Windows.Forms.Timer{Interval=250};
    readonly Label label=new Label{Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleCenter,Padding=new Padding(12)};
    string request;
    DateTime started;
    bool sent;
    protected override bool ShowWithoutActivation{get{return true;}}
    protected override CreateParams CreateParams{
        get {var p=base.CreateParams;p.ExStyle|=0x08000080;return p;}
    }
    BoardKey(){
        FormBorderStyle=FormBorderStyle.None;ShowInTaskbar=false;TopMost=true;StartPosition=FormStartPosition.Manual;
        Size=new Size(430,82);BackColor=Color.FromArgb(23,52,65);ForeColor=Color.White;
        label.Font=new Font("Microsoft YaHei UI",10);Controls.Add(label);
        hideLater.Tick+=(s,e)=>{hideLater.Stop();Hide();};
        watch.Tick+=(s,e)=>{
            if(request!=null&&(DateTime.UtcNow-started).TotalSeconds>(sent?17:origin!=IntPtr.Zero?8:4)){
                if(!sent)Console.WriteLine("ERROR "+request+" timeout");
                request=null;Toast("白板登记超时，请核对当前会话和白板状态。");
            }
        };
        watch.Start();
    }
    void Toast(string t){
        label.Text=t;var r=Screen.FromHandle(GetForegroundWindow()).WorkingArea;
        Location=new Point(r.Right-Width-18,r.Bottom-Height-18);Show();hideLater.Stop();hideLater.Start();
    }
    void Complete(string id,string text){
        if(request==id){request=null;Toast(text);}
    }
    protected override void WndProc(ref Message m){
        if(m.Msg!=0x312){base.WndProc(ref m);return;}
        var hwnd=GetForegroundWindow();
        if(request!=null){Toast("正在登记，请稍候。");return;}
        if(hwnd==IntPtr.Zero||unchecked((uint)(Environment.TickCount-GetMessageTime()))>400||
           GetWindow(hwnd,4)!=IntPtr.Zero||!IsWindowEnabled(hwnd)){Toast("请在客户端的主会话窗口重试。");return;}
        int pid;string provider=Client(hwnd,out pid);
        if(provider==null){Toast("请在 Codex、Antigravity 或 Claude Desktop 会话中使用。");return;}
        string id=request=Guid.NewGuid().ToString();sent=false;started=DateTime.UtcNow;
        waiting=null;origin=provider=="codex"?hwnd:IntPtr.Zero;originPid=pid;
        Console.WriteLine("BEGIN "+id+" "+provider);
        ThreadPool.QueueUserWorkItem(_=>{
            string key=null;bool fallback=false;
            try{
                if(GetForegroundWindow()==hwnd){
                    string first=Read(hwnd,provider);
                    if(first!=null||provider=="codex"){
                        Thread.Sleep(75);int current;
                        if(GetForegroundWindow()==hwnd&&first==Read(hwnd,provider)&&GetForegroundWindow()==hwnd&&
                           Client(hwnd,out current)==provider&&pid==current){key=first;fallback=first==null;}
                    }
                }
            }catch{}
            BeginInvoke((Action)(()=>{
                if(request!=id)return;
                if(fallback&&GetForegroundWindow()==hwnd&&(DateTime.UtcNow-started).TotalSeconds<=4){
                    waiting=id;Console.WriteLine("FALLBACK "+id);return;
                }
                if(key==null||GetForegroundWindow()!=hwnd||(DateTime.UtcNow-started).TotalSeconds>4){
                    Console.WriteLine("ERROR "+id+" ambiguous");
                    Complete(id,provider=="codex"?"无法确认 Codex 当前会话。已启用钩子时，可单独输入「登记白板」。":"未能唯一识别当前会话，未写入。请打开已保存的会话再试。");
                }else{sent=true;Console.WriteLine("KEY "+id+" "+key);}
            }));
        });
    }
    [STAThread] static int Main(string[] args){
        if(args.Length!=1)return 1;
        Console.OutputEncoding=new UTF8Encoding(false);
        var parent=Process.GetProcessById(int.Parse(args[0]));
        parent.EnableRaisingEvents=true;parent.Exited+=(s,e)=>Environment.Exit(0);
        if(parent.HasExited)return 1;
        Application.EnableVisualStyles();
        using(var instance=new Mutex(false,@"Local\TarobirdBoardCurrentWindow")){
            bool owns=false;try{owns=instance.WaitOne(2000);}catch(AbandonedMutexException){owns=true;}
            if(!owns){Console.WriteLine("CONFLICT");return 2;}
            using(var f=new BoardKey()){
                IntPtr h=f.Handle;
                bool ok=false;
                for(int i=0;i<10&&!ok;i++){ok=RegisterHotKey(h,1,0x4003,0x42);if(!ok)Thread.Sleep(220);}
                if(!ok){Console.WriteLine("CONFLICT");return 2;}
                Console.WriteLine("READY");
                ThreadPool.QueueUserWorkItem(_=>{
                    string line;
                    while((line=Console.ReadLine())!=null){
                        string[] parts;string text;
                        if(!Frame(line,out parts,out text))continue;
                        f.BeginInvoke((Action)(()=>{
                            if(parts[0]=="VERIFY")f.Verify(parts[1],text);
                            else f.Complete(parts[1],text);
                        }));
                    }
                    Environment.Exit(0);
                });
                try{Application.Run();}finally{UnregisterHotKey(h,1);}
            }
            instance.ReleaseMutex();
        }
        return 0;
    }
}
