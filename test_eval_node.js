var document = {
    getElementById: function(id) {
        return {
            className: '',
            style: {},
            classList: { add: function(){}, remove: function(){} }
        };
    }
};
var window = {
    location: { reload: function(){} },
    document: document
};
var $obj = {
    ready: function(fn) { fn(); return this; },
    text: function(val) { return this; },
    filter: function() { return this; },
    find: function() { return this; },
    removeClass: function() { return this; },
    addClass: function() { return this; },
    on: function() { return this; },
    data: function() { return 0; },
    trigger: function() { return this; }
};
var jQuery = function(sel) {
    if (typeof sel === 'function') {
        sel();
    }
    return $obj;
};
jQuery.fn = {};
var Ajax = { Request: function(){} };
var Slick = {
    Data: { DataView: function(){ return {}; } },
    Grid: function(){ return { resizeCanvas: function(){}, autosizeColumns: function(){}, invalidate: function(){} }; }
};
var order = function(){ this.columns = []; this.div = ''; };
var createGrid = function(){};
var onRowSelection = function(){};
var generateAllLinksForOrder = function(){ return ''; };
var getColumnsForSampleNotCollected = function(){ return []; };

var fs = require('fs');
var code = fs.readFileSync('ready_script.js', 'utf8');

code = code.replace("var selectedLabLocationName='';", "var selectedLabLocationName='Main Laboratory';");
code = code.replace("var showStats=function(s){", "var showStats=function(s){ console.log('showStats called with:', JSON.stringify(s));");

eval(code);

console.log("Finished executing ready_script with Main Laboratory!");
console.log("window.todaySampleNotCollectedList length:", window.todaySampleNotCollectedList ? window.todaySampleNotCollectedList.length : 'undefined');
console.log("window.backlogSampleNotCollectedList length:", window.backlogSampleNotCollectedList ? window.backlogSampleNotCollectedList.length : 'undefined');
console.log("window.todayOrderList length:", window.todayOrderList ? window.todayOrderList.length : 'undefined');
console.log("window.backlogOrderList length:", window.backlogOrderList ? window.backlogOrderList.length : 'undefined');
