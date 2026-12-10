<%@ page language="java" contentType="text/html; charset=utf-8"%>
<%
	// Render the banner at most once per request. On login, ValidateLogin.do
	// forwards (server-side, same request) into the dashboard, and the tiles
	// layout ends up being rendered a second time inside the page body, which
	// showed the header/menu twice until the next navigation. Request
	// attributes survive forwards/includes, so the nested copy is skipped.
	if (request.getAttribute("oe_common_banner_rendered") != null) {
		return;
	}
	request.setAttribute("oe_common_banner_rendered", Boolean.TRUE);
%>
<%@ taglib uri="/tags/struts-bean" prefix="bean"%>
<%@ taglib uri="/tags/struts-html" prefix="html"%>
<%@ taglib uri="/tags/struts-logic" prefix="logic"%>
<%@ taglib uri="/tags/labdev-view" prefix="app"%>

<%@ page import="us.mn.state.health.lims.common.util.SystemConfiguration,
				 us.mn.state.health.lims.common.util.ConfigurationProperties,
				 us.mn.state.health.lims.common.util.ConfigurationProperties.Property,
				 us.mn.state.health.lims.common.action.IActionConstants,
				 us.mn.state.health.lims.login.valueholder.UserSessionData,
				 us.mn.state.health.lims.menu.util.MenuUtil,
                 us.mn.state.health.lims.common.util.Versioning,
				 us.mn.state.health.lims.common.util.StringUtil"%>

<%!String path = "";
	String basePath = "";
	String bannerStyle = null;
	String menuItems[];
	boolean languageSwitch = false;
%>
<%
	path = request.getContextPath();
	basePath = path + "/";
	bannerStyle = SystemConfiguration.getInstance().getBannerStyle();
	languageSwitch = "true".equals(ConfigurationProperties.getInstance().getPropertyValue(Property.allowLanguageChange));
%>


<script language="JavaScript1.2">
// Prototype 1.5.1 overrides document.getElementsByClassName with document.evaluate(..., document.body)
// which throws "parameter 2 is not of type 'Node'" in modern Chrome when called by jQuery/Sizzle/SlickGrid/Lightbox.
(function(){
    if (typeof Document !== 'undefined' && Document.prototype && Document.prototype.getElementsByClassName) {
        var nativeDocGet = Document.prototype.getElementsByClassName;
        var nativeElGet = (typeof Element !== 'undefined' && Element.prototype && Element.prototype.getElementsByClassName) ? Element.prototype.getElementsByClassName : null;
        document.getElementsByClassName = function(className, parentElement) {
            var res = (parentElement && parentElement.nodeType === 1 && nativeElGet)
                ? nativeElGet.call(parentElement, className)
                : nativeDocGet.call(document, className);
            return Array.prototype.slice.call(res);
        };
    }
})();
function /*void*/ setLanguage( language ){
	//this weirdness is because we want the language to which we are changing, not the one we are in
    var languageMessage = "data-message-"+language;

	update = confirm(jQuery("#updateMessage").attr(languageMessage));

	if( update ){
		var form = window.document.forms[0];
		form.action = "LoginPage.do?lang=" + language;
		form.submit();
	}
}


//Note this is hardcoded for haiti clinical.  Message resources would be a good way to get both language and context
function displayHelp(){

    var url = '<%=basePath%>' + 'documentation/' + '<%= StringUtil.getContextualMessageForKey("documentation") %>';

	var	newwindow=window.open( url,'name','height=1000,width=850, menuBar=yes');

	if (window.focus) {newwindow.focus()}
}

</script>

<!-- New additions below by mark47 -->
<link rel="stylesheet" type="text/css" href="<%=basePath%>css/menu.css?ver=<%= Versioning.getBuildNumber() %>" />

<%
	if (bannerStyle == SystemConfiguration.DEFAULT_BANNER_STYLE) {
%>

<div id="header">
  <div id="oe-logo">
    <img src="images/openelis_logo.png" title="OpenELIS" alt="OpenELIS" />
  </div>
</div>

<div align="center" style="margin: 20px auto; width: 800px">
<h2><bean:message key="ellis.openelis" /></h2></div>
</div>


<%
	} else {  //haiti, if another style is added use a case statement
%>

<!-- Begin new menu -->

<script type="text/javascript" src="<%=basePath%>scripts/menu/hoverIntent.js?ver=<%= Versioning.getBuildNumber() %>"></script>
<script type="text/javascript" src="<%=basePath%>scripts/menu/superfish.js?ver=<%= Versioning.getBuildNumber() %>"></script>
<script type="text/javascript" src="<%=basePath%>scripts/menu/supersubs.js?ver=<%= Versioning.getBuildNumber() %>"></script>
<script type="text/javascript" src="<%=basePath%>scripts/menu/supposition.js?ver=<%= Versioning.getBuildNumber() %>"></script>
<script type="text/javascript">
	// initialize superfish menu plugin. supposition added to allow sub-menus on left when window size is too small.
	jQuery(function(){
		jQuery('ul.nav-menu').supersubs({
			minWidth: 9,
			maxWidth: 100,
			extraWidth: 1
		}).superfish({
			delay: 400,
			speed: 0
		}).supposition();

		// Keep-alive heartbeat every 4 minutes to prevent unexpected session timeout while working
		if (!window._oeKeepAliveInterval) {
			window._oeKeepAliveInterval = setInterval(function() {
				try {
					var xhr = new XMLHttpRequest();
					xhr.open('GET', '<%=basePath%>pages/common/sessionKeepAlive.jsp?_=' + Date.now(), true);
					xhr.send();
				} catch (e) {}
			}, 240000);
		}
	});
</script>
<!--[if ie]>
<link rel="stylesheet" type="text/css" href="<%=basePath%>css/menu-ie7.css?ver=<%= Versioning.getBuildNumber() %>" />
<![endif]-->

<div id="header">
  	<div id="oe-logo" style="width: 89px" onclick="navigateToHomePage();"><img src="images/openelis_logo.png" title="OpenELIS" alt="OpenELIS" /></div>
	<div class="header-def">
 		<div style="display: block">
			<%
				UserSessionData usd = null;
				if (request.getSession().getAttribute(IActionConstants.USER_SESSION_DATA) != null) {
					usd = (UserSessionData) request.getSession().getAttribute(IActionConstants.USER_SESSION_DATA);
			%>
			<div id="user-info"><div><%=usd.getElisUserName()%> - <html:link page="/LogoutPage.do" styleId="log-out-link" titleKey="homePage.menu.logOut.toolTip"><bean:message key="homePage.menu.logOut.toolTip"/></html:link></div></div>
		<%
			String locName = (String) session.getAttribute("selectedLabLocationName");
			if (locName == null || locName.trim().isEmpty()) {
				locName = "Main Laboratory";
				session.setAttribute("selectedLabLocationName", locName);
				session.setAttribute("selectedLabLocationCode", "MAIN_LAB");
			}
		%>
		<div style="background:#27ae60;color:white;padding:2px 8px;border-radius:3px;font-size:11px;display:inline-block;margin-top:2px;">
			Location: <strong><%= locName %></strong> <a href="LocationSelect.do" style="color:#fff;text-decoration:underline;">(Change)</a>
			<a href="SampleTransfer.do" style="color:#fff;text-decoration:underline;margin-left:8px;background:rgba(255,255,255,0.2);padding:1px 6px;border-radius:3px;">Transfer Sample</a>
		</div>
			<%
				}
			%>
  	  		<div id="oe-title" onclick="navigateToHomePage();"><%=StringUtil.getContextualMessageForKey("title.default")%></div>
  		</div>
  		<div id="oe-version" style="display: block">
    		<div id="appVersion">
    		<bean:message key="ellis.version" />:&nbsp;
		    <%= ConfigurationProperties.getInstance().getPropertyValue(Property.releaseNumber)%> (<%= ConfigurationProperties.getInstance().getPropertyValue(Property.buildNumber) %>)&nbsp;&nbsp;&nbsp;
	        </div>

		    <% if("true".equals(ConfigurationProperties.getInstance().getPropertyValueLowerCase(Property.TrainingInstallation))){ %>
		      <div id="training-alert"><span title="<bean:message key="training.note"/>"><bean:message key="training.note"/></span></div>
		    <% } %>
  		</div>
<%
	if (usd != null) {
%>

<%= MenuUtil.getMenuAsHTML(path) %>

<%
		}
%>

	</div>
</div> <!-- Closes id=header -->
<script type="text/javascript">
// Safety net: keep only the first top banner if a second one ever reaches the page,
// and hide our own banner when this page is shown inside a frame that already has one.
(function(){
	function dedupeOeHeader(){
		try {
			var hs = document.querySelectorAll('div#header');
			for (var i = 1; i < hs.length; i++) { hs[i].parentNode.removeChild(hs[i]); }
			if (window.self !== window.top && window.top.document.getElementById('header') && hs.length) {
				hs[0].style.display = 'none';
			}
		} catch (e) {}
	}
	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', dedupeOeHeader, false);
	} else { dedupeOeHeader(); }
})();
// A deliberate click on a "Lab Dashboard" link must open the dashboard even if a
// "return to Samples page" marker is pending (see labDashboard.jsp).
(function(){
	if (window._oeDashClickHooked) return; window._oeDashClickHooked = true;
	document.addEventListener('click', function(ev){
		try {
			var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
			if (a && /(Lab)?Dashboard\.do/i.test(a.getAttribute('href') || '')) {
				sessionStorage.setItem('oeExplicitDashboard', '1');
			}
		} catch (e) {}
	}, true);
})();
</script>

<%

	}
%>

<% if( languageSwitch && "loginForm".equals((String)request.getAttribute(IActionConstants.FORM_NAME)) ){ %>
  <div id="language-chooser"> <bean:message key="banner.message.selectLanguage"/>
    <select onchange="setLanguage(this.options[this.selectedIndex].value)">
        <option selected></option>
        <option value="en_US"><bean:message bundle="setOfLanguagesBundle" key="en_US"/></option>
        <option value="fr-FR"><bean:message bundle="setOfLanguagesBundle" key="fr-FR"/></option>
        <option value="es-ES"><bean:message bundle="setOfLanguagesBundle" key="es-ES"/></option>
		   <option value="pt-BR"><bean:message bundle="setOfLanguagesBundle" key="pt-BR"/></option>
    </select>
  </div>
  <span id = "updateMessage"
    data-message-en_US = '<bean:message bundle="setOfLanguagesBundle" key="languageConfirmation.message.english"/>'
    data-message-fr-FR = '<bean:message bundle="setOfLanguagesBundle" key="languageConfirmation.message.french"/>'
    data-message-es-ES = '<bean:message bundle="setOfLanguagesBundle" key="languageConfirmation.message.spanish"/>'
	     data-message-pt-BR = '<bean:message bundle="setOfLanguagesBundle" key="languageConfirmation.message.portuguese"/>'
    ></span>
<% } %>

