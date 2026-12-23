// MoonCloud: окно с официальным soundcloud.com, трей, горячие клавиши и встроенный inject.js.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("MoonCloud")]
[assembly: AssemblyProduct("MoonCloud")]
[assembly: AssemblyVersion("1.0.0.0")]

namespace MoonCloud
{
    // ---------- WebView2 COM (порядок методов = порядок в таблице интерфейса) ----------
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left, Top, Right, Bottom; }

    [ComImport, Guid("b96d755e-0319-4e92-a296-23436f46a1fc"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IEnvironment
    {
        void CreateController(IntPtr hwnd, IControllerHandler handler);
    }

    [ComImport, Guid("4d00c0d1-9434-4eb6-8078-8697a560334f"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IController
    {
        int GetIsVisible();
        [PreserveSig] int PutIsVisible(int v);
        RECT GetBounds();
        [PreserveSig] int PutBounds(RECT r);
        void _zoomGet(); [PreserveSig] int PutZoomFactor(double z); void _zoomAdd(); void _zoomRemove(); void _setBoundsZoom();
        [PreserveSig] int MoveFocus(int reason);
        void _mfAdd(); void _mfRemove(); void _gfAdd(); void _gfRemove(); void _lfAdd(); void _lfRemove(); void _akAdd(); void _akRemove();
        void _parentGet(); void _parentPut();
        [PreserveSig] int NotifyParentWindowPositionChanged();
        void Close();
        IWebView GetWebView();
    }

    [ComImport, Guid("76eceacb-0462-4d94-ac83-423a6793775e"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IWebView
    {
        ISettings GetSettings();
        void _source();
        void Navigate([MarshalAs(UnmanagedType.LPWStr)] string uri);
        void _navString();
        void _e1(); void _e2(); void _e3(); void _e4(); void _e5(); void _e6(); void _e7(); void _e8(); void _e9(); void _e10();
        void _e11(); void _e12(); void _e13(); void _e14(); void _e15(); void _e16(); void _e17(); void _e18(); void _e19(); void _e20();
        void AddScriptToExecuteOnDocumentCreated([MarshalAs(UnmanagedType.LPWStr)] string js, IntPtr handler);
        void _removeScript();
        [PreserveSig] int ExecuteScript([MarshalAs(UnmanagedType.LPWStr)] string js, IntPtr handler);
        void _capture();
        [PreserveSig] int Reload();
        void _postJson(); void _postString(); long AddWebMessageReceived(IMessageHandler handler); void _wmRemove(); void _cdp(); void _pid(); void _canBack(); void _canFwd();
        void GoBack();
        void GoForward();
        void _cdpEvents(); void _stop();
        long AddNewWindowRequested(INewWindowHandler handler);
        void _nwRemove();
        long AddDocumentTitleChanged(ITitleHandler handler);
        void _titleRemove();
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetDocumentTitle();
    }

    [ComImport, Guid("e562e4f0-d7fa-43ac-8d71-c05150499f00"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface ISettings
    {
        void _1(); void _2(); void _3(); void _4(); void _5(); void _6(); void _7();
        void PutIsStatusBarEnabled(int v);
    }

    [ComImport, Guid("34acb11c-fc37-4418-9132-f9c21d1eafb9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface INewWindowArgs
    {
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetUri();
        void _putNew(); void _getNew();
        void PutHandled(int v);
    }

    [ComImport, Guid("4e8a3389-c9d8-4bd2-b6b5-124fee6cc14d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IEnvironmentHandler { [PreserveSig] int Invoke(int hr, IEnvironment env); }
    [ComImport, Guid("6c4819f3-c9b7-4260-8127-c9f5bde7f68c"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IControllerHandler { [PreserveSig] int Invoke(int hr, IController controller); }
    [ComImport, Guid("d4c185fe-c81c-4989-97af-2d3fa7ab5651"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface INewWindowHandler { [PreserveSig] int Invoke(IntPtr sender, INewWindowArgs args); }
    [ComImport, Guid("f5f2b923-953e-4042-9f95-f3a118e1afd4"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface ITitleHandler { [PreserveSig] int Invoke(IntPtr sender, IntPtr args); }

    [ComImport, Guid("57213f19-00e6-49fa-8e07-898ea01ecbd2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IMessageHandler { [PreserveSig] int Invoke(IntPtr sender, IMessageArgs args); }
    [ComImport, Guid("0f99a40c-e962-4207-9e92-e3d542eff849"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IMessageArgs
    {
        void _source(); void _json();
        [PreserveSig] int TryGetString([MarshalAs(UnmanagedType.LPWStr)] out string text);
    }

    [ComImport, Guid("00f206a7-9d17-4605-91f6-4e8e4de192e3"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface ISuspendHandler { [PreserveSig] int Invoke(int hr, int suspended); }

    // Экономия в трее. Нужные методы есть только в новых версиях интерфейса ICoreWebView2 (_3 и _19),
    // поэтому вызываем их по номеру в таблице; в старом WebView2 их нет, и тогда всё работает как раньше.
    [ComVisible(true)]
    public class PowerSaver : ISuspendHandler
    {
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Call(IntPtr self);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Put(IntPtr self, int value);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Suspend(IntPtr self, IntPtr handler);

        readonly IntPtr v3, v19, handler;

        public PowerSaver(IWebView web)
        {
            IntPtr unknown = Marshal.GetIUnknownForObject(web);
            v3 = Query(unknown, "a0d6df20-3b92-416d-aa0c-437a9c727857");
            v19 = Query(unknown, "6921f954-79b0-437f-a997-c85811897c68");
            Marshal.Release(unknown);
            handler = Marshal.GetComInterfaceForObject(this, typeof(ISuspendHandler));
        }

        static IntPtr Query(IntPtr unknown, string id)
        {
            Guid g = new Guid(id);
            IntPtr p;
            return Marshal.QueryInterface(unknown, ref g, out p) >= 0 ? p : IntPtr.Zero;
        }

        static T Method<T>(IntPtr self, int slot)
        {
            return (T)(object)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(self), slot * IntPtr.Size), typeof(T));
        }

        public void SetLowMemory(bool low)
        {
            if (v19 != IntPtr.Zero) Check("memory level", Method<Put>(v19, 120)(v19, low ? 1 : 0));
        }

        public bool Asleep { get; private set; }

        public void Sleep()
        {
            if (v3 == IntPtr.Zero || Asleep) return;
            Asleep = Check("suspend", Method<Suspend>(v3, 68)(v3, handler));
        }

        public void Wake()
        {
            if (!Asleep) return;
            Asleep = false;
            Check("resume", Method<Call>(v3, 69)(v3));
        }

        int ISuspendHandler.Invoke(int hr, int suspended)
        {
            if (hr < 0 || suspended == 0) Asleep = false; // движок отказался, попробуем позже
            return 0;
        }

        static bool Check(string what, int hr)
        {
            if (hr < 0) Program.Log(what + ": 0x" + hr.ToString("X8"));
            return hr >= 0;
        }
    }

    static class Native
    {
        [DllImport("WebView2Loader.dll", CharSet = CharSet.Unicode)]
        public static extern int CreateCoreWebView2EnvironmentWithOptions(string browser, string data, IntPtr options, IEnvironmentHandler handler);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern IntPtr LoadLibrary(string path);
        [DllImport("user32.dll", SetLastError = true)] public static extern bool RegisterHotKey(IntPtr h, int id, uint mods, uint vk);
        [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr h, int id);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int RegisterWindowMessage(string name);
        [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
        [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int v, int size);
    }

    // Меню в трее: тёмное, со скруглениями, в цветах выбранной темы
    class MenuLook : ToolStripRenderer
    {
        public Color Bar = Color.FromArgb(34, 38, 43), Accent = Color.FromArgb(255, 85, 0);

        public static Color Mix(Color a, Color b, double k)
        {
            return Color.FromArgb((int)(a.R + (b.R - a.R) * k), (int)(a.G + (b.G - a.G) * k), (int)(a.B + (b.B - a.B) * k));
        }

        static GraphicsPath Round(Rectangle r, int d)
        {
            var p = new GraphicsPath();
            p.AddArc(r.Left, r.Top, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Top, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.Left, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e)
        {
            var r = new Rectangle(Point.Empty, e.ToolStrip.Size);
            using (var b = new LinearGradientBrush(r, Mix(Bar, Color.White, 0.05), Mix(Bar, Color.Black, 0.35), 90f)) e.Graphics.FillRectangle(b, r);
        }

        protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e)
        {
            if (!e.Item.Selected || !e.Item.Enabled) return;
            var r = new Rectangle(7 - e.Item.Bounds.X, 1, e.ToolStrip.Width - 15, e.Item.Height - 3); // от края меню, а не пункта
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath p = Round(r, 14))
            using (var fill = new LinearGradientBrush(r, Color.FromArgb(150, Accent), Color.FromArgb(95, Accent), 90f))
            using (var rim = new Pen(Color.FromArgb(60, Color.White)))
            {
                e.Graphics.FillPath(fill, p);
                e.Graphics.DrawPath(rim, p);
            }
        }

        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
        {
            e.TextRectangle = new Rectangle(20 - e.Item.Bounds.X, 0, e.ToolStrip.Width - 30, e.Item.Height);
            e.TextFormat = TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine;
            e.TextColor = e.Item.Selected ? Color.White : Color.FromArgb(226, 231, 235);
            base.OnRenderItemText(e);
        }

        protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs e)
        {
            int y = e.Item.Height / 2;
            using (var p = new Pen(Color.FromArgb(38, Color.White))) e.Graphics.DrawLine(p, 20 - e.Item.Bounds.X, y, e.ToolStrip.Width - 21 - e.Item.Bounds.X, y);
        }
    }

    public class MainForm : Form, IEnvironmentHandler, IControllerHandler, INewWindowHandler, ITitleHandler, IMessageHandler
    {
        const int WM_HOTKEY = 0x0312;
        const int MaxLook = 4000; // символов в look.json, с большим запасом
        public static readonly int ShowMessage = Native.RegisterWindowMessage("MoonCloud.Show");
        // Всплывающие окна входа остаются в приложении, остальные ссылки открываются в браузере.
        static readonly string[] InApp = { "soundcloud.com", "accounts.google.com", "appleid.apple.com", "facebook.com" };

        readonly string data;
        readonly NotifyIcon tray = new NotifyIcon();
        readonly ContextMenuStrip menu = new ContextMenuStrip();
        readonly MenuLook menuLook = new MenuLook();
        List<string[]> busyKeys = new List<string[]>(); // сочетания, занятые другой программой
        int nextKeyId = 1;
        readonly Dictionary<int, string> hotkeys = new Dictionary<int, string>();
        IController controller;
        IWebView web;
        PowerSaver power;
        const int SleepAfterSeconds = 600; // тишина в трее, после которой страница засыпает
        readonly System.Windows.Forms.Timer quietTimer = new System.Windows.Forms.Timer { Interval = 20000 };
        DateTime lastSound;
        bool playing = true; // сообщает страница; пока не сообщила, считаем, что играет, и не усыпляем
        bool quitting;
        FormWindowState lastState = FormWindowState.Normal;

        public MainForm(string dataDir)
        {
            data = dataDir;
            Text = "MoonCloud";
            BackColor = Color.FromArgb(18, 18, 18);
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            MinimumSize = new Size(640, 480);
            LoadBounds();

            menu.Renderer = menuLook;
            menu.ShowImageMargin = false;
            menu.Font = new Font("Segoe UI", 10f);
            menu.HandleCreated += delegate { PaintFrame(menu.Handle); int round = 2; Native.DwmSetWindowAttribute(menu.Handle, 33, ref round, 4); };
            menu.Items.Add("Показать / скрыть", null, delegate { Toggle(); });
            menu.Items.Add(new ToolStripSeparator());
            AddCommand(menu, "Играть / пауза", "play_pause");
            AddCommand(menu, "Следующий", "next");
            AddCommand(menu, "Предыдущий", "previous");
            AddCommand(menu, "Лайк", "like");
            AddCommand(menu, "Моя волна", "my_wave");
            AddCommand(menu, "Эквалайзер", "equalizer");
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Обновить страницу", null, delegate { if (web != null) { power.Wake(); web.Reload(); } });
            menu.Items.Add("Горячие клавиши…", null, delegate { Process.Start("notepad.exe", "\"" + HotkeyFile + "\""); });
            menu.Items.Add("Выход", null, delegate { quitting = true; Close(); });
            foreach (ToolStripItem item in menu.Items)
                if (item is ToolStripMenuItem) { item.Padding = new Padding(8, 5, 52, 5); item.Margin = new Padding(0, 1, 0, 1); }
            menu.Items[0].Margin = new Padding(0, 7, 0, 1);
            menu.Items[menu.Items.Count - 1].Margin = new Padding(0, 1, 0, 7);
            ApplyTheme(ReadTheme());
            tray.Icon = Icon;
            tray.Text = "MoonCloud";
            tray.ContextMenuStrip = menu;
            tray.MouseClick += delegate(object s, MouseEventArgs e) { if (e.Button == MouseButtons.Left) Toggle(); };
            tray.Visible = true;
        }

        // ---------- цвета темы: заголовок окна и меню ----------
        string ThemeFile { get { return Path.Combine(data, "theme.txt"); } }

        // Весь выбранный вид (тема, акцент, шрифт, масштаб) в JSON от страницы
        string LookFile { get { return Path.Combine(data, "look.json"); } }

        string InjectScript()
        {
            string look = "";
            try { look = File.ReadAllText(LookFile); } catch (IOException) { } // ещё не сохраняли
            if (look.Length > MaxLook) look = "";
            return Program.ResourceText("inject.js").Replace("%MOON_LOOK%", Uri.EscapeDataString(look).Replace("'", "%27"));
        }

        string ReadTheme()
        {
            try { return File.ReadAllText(ThemeFile); } catch (IOException) { return ""; } // первый запуск
        }

        static bool ParseColor(string s, out Color c)
        {
            int n;
            bool ok = s.Length == 7 && s[0] == '#' && int.TryParse(s.Substring(1), System.Globalization.NumberStyles.HexNumber, null, out n);
            c = ok ? ColorTranslator.FromHtml(s) : Color.Empty;
            return ok;
        }

        bool ApplyTheme(string theme)
        {
            string[] p = theme.Split(',');
            Color bar, accent;
            if (p.Length != 2 || !ParseColor(p[0], out bar) || !ParseColor(p[1], out accent)) return false;
            menuLook.Bar = bar;
            menuLook.Accent = accent;
            if (IsHandleCreated) PaintFrame(Handle);
            if (menu.IsHandleCreated) PaintFrame(menu.Handle);
            return true;
        }

        // Windows 11: цвет рамки, заголовка и текста в нём. В Windows 10 вызов просто ничего не меняет.
        void PaintFrame(IntPtr h)
        {
            int border = ColorTranslator.ToWin32(MenuLook.Mix(menuLook.Bar, Color.White, 0.14));
            int caption = ColorTranslator.ToWin32(menuLook.Bar);
            int text = ColorTranslator.ToWin32(Color.FromArgb(232, 236, 239));
            Native.DwmSetWindowAttribute(h, 34, ref border, 4);
            Native.DwmSetWindowAttribute(h, 35, ref caption, 4);
            Native.DwmSetWindowAttribute(h, 36, ref text, 4);
        }

        string HotkeyFile { get { return Path.Combine(data, "hotkeys.ini"); } }
        string WindowFile { get { return Path.Combine(data, "window.txt"); } }

        void AddCommand(ContextMenuStrip menu, string title, string cmd)
        {
            menu.Items.Add(title, null, delegate { Run(cmd); });
        }

        // ---------- запуск WebView2 ----------
        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            int on = 1;
            Native.DwmSetWindowAttribute(Handle, 20, ref on, 4);
            PaintFrame(Handle);
        }

        protected override void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            string profile = Path.Combine(data, "profile");
            Directory.CreateDirectory(profile);
            int hr = Native.CreateCoreWebView2EnvironmentWithOptions(null, profile, IntPtr.Zero, this);
            if (hr < 0) Fail(hr);
            LoadHotkeys();
        }

        void Fail(int hr)
        {
            MessageBox.Show("Не удалось запустить WebView2 (0x" + hr.ToString("X8") + ").\nПроверьте, что установлен Microsoft Edge WebView2 Runtime.",
                "MoonCloud", MessageBoxButtons.OK, MessageBoxIcon.Error);
            quitting = true;
            Close();
        }

        int IEnvironmentHandler.Invoke(int hr, IEnvironment env)
        {
            if (hr < 0 || env == null) { BeginInvoke((Action)delegate { Fail(hr); }); return 0; }
            env.CreateController(Handle, this);
            return 0;
        }

        int IControllerHandler.Invoke(int hr, IController c)
        {
            if (hr < 0 || c == null) { BeginInvoke((Action)delegate { Fail(hr); }); return 0; }
            controller = c;
            web = c.GetWebView();
            power = new PowerSaver(web);
            quietTimer.Tick += delegate { SleepIfQuiet(); };
            web.GetSettings().PutIsStatusBarEnabled(0);
            web.AddScriptToExecuteOnDocumentCreated(InjectScript(), IntPtr.Zero);
            web.AddWebMessageReceived(this);
            web.AddNewWindowRequested(this);
            web.AddDocumentTitleChanged(this);
            FitWebView();
            UpdateVisibility();
            web.Navigate("https://soundcloud.com/discover");
            controller.MoveFocus(0);
            return 0;
        }

        int INewWindowHandler.Invoke(IntPtr sender, INewWindowArgs args)
        {
            Uri uri;
            if (!Uri.TryCreate(args.GetUri(), UriKind.Absolute, out uri)) return 0;
            if (uri.Scheme != "http" && uri.Scheme != "https") return 0; // about:blank и т.п. — окна входа
            foreach (string host in InApp)
                if (uri.Host == host || uri.Host.EndsWith("." + host)) return 0;
            args.PutHandled(1);
            Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
            return 0;
        }

        // Сообщения от страницы: "look:{json}", "zoom:75".."zoom:125","theme:#rrggbb,#rrggbb", "playing:0" или "playing:1"
        int IMessageHandler.Invoke(IntPtr sender, IMessageArgs args)
        {
            string text; int percent;
            if (args.TryGetString(out text) < 0 || text == null) return 0;
            if (text.StartsWith("theme:"))
            {
                string theme = text.Substring(6);
                if (theme != ReadTheme() && ApplyTheme(theme))
                    try { File.WriteAllText(ThemeFile, theme); } catch (IOException) { }
            }
            else if (text.StartsWith("look:"))
            {
                if (text.Length <= MaxLook)
                    try { File.WriteAllText(LookFile, text.Substring(5)); } catch (IOException e) { Program.Log("look.json: " + e.Message); }
            }
            else if (text.StartsWith("playing:"))
            {
                playing = text != "playing:0";
                lastSound = DateTime.UtcNow;
            }
            else if (text.StartsWith("zoom:") && int.TryParse(text.Substring(5), out percent))
                controller.PutZoomFactor(Math.Max(75, Math.Min(125, percent)) / 100.0);
            return 0;
        }

        int ITitleHandler.Invoke(IntPtr sender, IntPtr args)
        {
            string t = web.GetDocumentTitle();
            Text = string.IsNullOrEmpty(t) ? "MoonCloud" : t + " — MoonCloud";
            tray.Text = Text.Length > 63 ? Text.Substring(0, 62) + "…" : Text; // предел NotifyIcon — 63 символа
            return 0;
        }

        // ---------- окно ----------
        // Спрятанное или свёрнутое окно не рисуется, музыка при этом играет
        void UpdateVisibility()
        {
            if (controller == null) return;
            bool shown = Visible && WindowState != FormWindowState.Minimized;
            if (shown == quietTimer.Enabled) // состояние изменилось
            {
                if (shown) power.Wake();
                power.SetLowMemory(!shown);
                lastSound = DateTime.UtcNow;
                quietTimer.Enabled = !shown;
            }
            controller.PutIsVisible(shown ? 1 : 0);
        }

        void SleepIfQuiet()
        {
            if (power.Asleep) return;
            if (playing) lastSound = DateTime.UtcNow;
            else if ((DateTime.UtcNow - lastSound).TotalSeconds >= SleepAfterSeconds) power.Sleep();
        }

        protected override void OnVisibleChanged(EventArgs e)
        {
            base.OnVisibleChanged(e);
            UpdateVisibility();
        }

        void FitWebView()
        {
            if (controller == null || WindowState == FormWindowState.Minimized) return;
            RECT r = new RECT { Left = 0, Top = 0, Right = ClientSize.Width, Bottom = ClientSize.Height };
            controller.PutBounds(r);
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if (WindowState != FormWindowState.Minimized) lastState = WindowState;
            FitWebView();
            UpdateVisibility();
        }

        protected override void OnMove(EventArgs e)
        {
            base.OnMove(e);
            if (controller != null) controller.NotifyParentWindowPositionChanged();
        }

        protected override void OnActivated(EventArgs e)
        {
            base.OnActivated(e);
            if (busyKeys.Count > 0) busyKeys = busyKeys.FindAll(k => !TryHotkey(k[0], k[1])); // вдруг сочетания уже освободились
            if (controller != null && Visible && WindowState != FormWindowState.Minimized) controller.MoveFocus(0); // отказ не страшен: фокус вернётся по клику
        }

        void Reveal()
        {
            Show();
            if (WindowState == FormWindowState.Minimized) WindowState = lastState;
            Activate();
        }

        void Toggle()
        {
            if (Visible && WindowState != FormWindowState.Minimized) Hide(); else Reveal();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!quitting && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; Hide(); return; } // крестик = в трей
            SaveBounds();
            foreach (int id in hotkeys.Keys) Native.UnregisterHotKey(Handle, id);
            tray.Visible = false;
            quietTimer.Stop();
            if (controller != null) controller.Close();
            base.OnFormClosing(e);
        }

        void LoadBounds()
        {
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1280, 820);
            try
            {
                string[] p = File.ReadAllText(WindowFile).Split(' ');
                var r = new Rectangle(int.Parse(p[0]), int.Parse(p[1]), int.Parse(p[2]), int.Parse(p[3]));
                foreach (Screen s in Screen.AllScreens)
                    if (s.WorkingArea.IntersectsWith(r)) { StartPosition = FormStartPosition.Manual; Bounds = r; break; }
                if (p[4] == "1") WindowState = FormWindowState.Maximized;
            }
            catch (Exception) { } // нет файла или он испорчен — размеры по умолчанию
        }

        void SaveBounds()
        {
            Rectangle r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            try { File.WriteAllText(WindowFile, string.Format("{0} {1} {2} {3} {4}", r.X, r.Y, r.Width, r.Height, lastState == FormWindowState.Maximized ? 1 : 0)); }
            catch (IOException) { }
        }

        // ---------- команды и горячие клавиши ----------
        void Run(string cmd)
        {
            if (cmd == "show_hide") { Toggle(); return; }
            if (web == null) return;
            if (cmd == "equalizer") Reveal();
            power.Wake();
            lastSound = DateTime.UtcNow;
            int hr = web.ExecuteScript("window.__moon && window.__moon.command('" + cmd + "')", IntPtr.Zero);
            if (hr < 0) Program.Log("ExecuteScript " + cmd + ": 0x" + hr.ToString("X8"));
        }

        void LoadHotkeys()
        {
            if (!File.Exists(HotkeyFile)) File.WriteAllText(HotkeyFile, Program.ResourceText("hotkeys.ini"), new UTF8Encoding(true));
            var known = new HashSet<string> { "play_pause", "next", "previous", "like", "volume_up", "volume_down", "my_wave", "equalizer", "show_hide", "toggle_dock" };
            // Файл мог остаться от прошлой версии, где этого действия не было
            if (!File.ReadAllText(HotkeyFile).Contains("toggle_dock")) File.AppendAllText(HotkeyFile, "\r\ntoggle_dock=ctrl+alt+H\r\n", new UTF8Encoding(false));
            foreach (string raw in File.ReadAllLines(HotkeyFile))
            {
                string line = raw.Trim();
                int eq = line.IndexOf('=');
                if (line.StartsWith("#") || eq < 0) continue;
                string action = line.Substring(0, eq).Trim();
                foreach (string part in line.Substring(eq + 1).Split(','))
                {
                    string combo = part.Trim();
                    if (combo == "") continue;
                    if (!known.Contains(action) || !TryHotkey(action, combo)) busyKeys.Add(new[] { action, combo });
                }
            }
            foreach (string[] k in busyKeys) Program.Log("hotkey is busy or invalid: " + k[0] + " = " + k[1]);
        }

        bool TryHotkey(string action, string combo)
        {
            uint mods, vk;
            if (!ParseCombo(combo, out mods, out vk) || !Native.RegisterHotKey(Handle, nextKeyId, mods, vk)) return false;
            hotkeys[nextKeyId++] = action;
            return true;
        }

        static bool ParseCombo(string combo, out uint mods, out uint vk)
        {
            mods = 0; vk = 0;
            foreach (string p in combo.Split('+'))
            {
                string k = p.Trim().ToLowerInvariant();
                if (k == "ctrl") mods |= 2;
                else if (k == "alt") mods |= 1;
                else if (k == "shift") mods |= 4;
                else if (k == "win") mods |= 8;
                else
                {
                    if (k.Length == 1 && char.IsDigit(k[0])) k = "d" + k;
                    Keys key;
                    if (vk != 0 || !Enum.TryParse(k, true, out key)) return false;
                    vk = (uint)key;
                }
            }
            return vk != 0;
        }

        protected override void WndProc(ref Message m)
        {
            string cmd;
            if (m.Msg == WM_HOTKEY && hotkeys.TryGetValue(m.WParam.ToInt32(), out cmd)) Run(cmd);
            else if (m.Msg == ShowMessage && ShowMessage != 0) Reveal();
            base.WndProc(ref m);
        }
    }

    static class Program
    {
        public static byte[] Resource(string name)
        {
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            using (var m = new MemoryStream()) { s.CopyTo(m); return m.ToArray(); }
        }

        public static string ResourceText(string name)
        {
            using (var r = new StreamReader(new MemoryStream(Resource(name)), Encoding.UTF8)) return r.ReadToEnd();
        }

        static void AskToCloseOld(string name)
        {
            MessageBox.Show("Чтобы перенести вход и настройки, закройте " + name + ":\nзначок возле часов → правая кнопка → «Выход».\nПотом запустите MoonCloud ещё раз.",
                "MoonCloud", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }

        static string logFile;
        public static void Log(string text)
        {
            try { File.AppendAllText(logFile, DateTime.Now.ToString("s") + " " + text + Environment.NewLine); } catch (IOException) { }
        }

        [STAThread]
        static void Main()
        {
            // MOON_DATA — другая папка данных (отдельный профиль)
            string data = Environment.GetEnvironmentVariable("MOON_DATA");
            if (string.IsNullOrEmpty(data))
            {
                string root = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                data = Path.Combine(root, "MoonCloud");
                // Программа раньше называлась Moon, а ещё раньше WaveCloud: забираем её вход и настройки
                foreach (string name in new[] { "Moon", "WaveCloud" })
                {
                    string old = Path.Combine(root, name);
                    if (Directory.Exists(data) || !Directory.Exists(old)) continue;
                    try { Directory.Move(old, data); }
                    catch (IOException) { AskToCloseOld(name); return; }
                    catch (UnauthorizedAccessException) { AskToCloseOld(name); return; }
                }
            }
            Directory.CreateDirectory(data);

            logFile = Path.Combine(data, "errors.log");
            Application.ThreadException += delegate(object s, ThreadExceptionEventArgs e) { Log(e.Exception.ToString()); };

            bool first;
            using (new Mutex(true, "MoonCloud.SingleInstance", out first))
            {
                if (!first) { Native.PostMessage((IntPtr)0xffff, MainForm.ShowMessage, IntPtr.Zero, IntPtr.Zero); return; }
                Application.EnableVisualStyles();

                string loader = Path.Combine(data, "WebView2Loader.dll");
                byte[] dll = Resource("WebView2Loader.dll");
                if (!File.Exists(loader) || new FileInfo(loader).Length != dll.Length) File.WriteAllBytes(loader, dll);
                if (Native.LoadLibrary(loader) == IntPtr.Zero) { MessageBox.Show("Не удалось загрузить WebView2Loader.dll", "MoonCloud"); return; }

                string args = Environment.GetEnvironmentVariable("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS");
                Environment.SetEnvironmentVariable("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", (args + " --autoplay-policy=no-user-gesture-required --disable-features=msWebOOUI,msPdfOOUI,Translate,MediaRouter,OptimizationHints").Trim());
                Application.Run(new MainForm(data));
            }
        }
    }
}
