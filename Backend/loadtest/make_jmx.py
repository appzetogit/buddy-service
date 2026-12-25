"""Builds buddy-readonly-load.jmx (read-only customer journeys: Quick Commerce + Food). No writes, no OTP, no orders."""
from xml.sax.saxutils import escape

import utils.transport
import utils.session
Q = "lat=29.2104&amp;lng=78.9619"


def sampler(name, path, extra=""):
    return f"""
        <HTTPSamplerProxy guiclass="HttpTestSampleGui" testclass="HTTPSamplerProxy" testname="{escape(name)}" enabled="true">
          <elementProp name="HTTPsampler.Arguments" elementType="Arguments" guiclass="HTTPArgumentsPanel" testclass="Arguments" enabled="true"><collectionProp name="Arguments.arguments"/></elementProp>
          <stringProp name="HTTPSampler.path">{path}</stringProp>
          <stringProp name="HTTPSampler.method">GET</stringProp>
          <boolProp name="HTTPSampler.follow_redirects">true</boolProp>
          <boolProp name="HTTPSampler.use_keepalive">true</boolProp>
          <stringProp name="HTTPSampler.embedded_url_re"></stringProp>
        </HTTPSamplerProxy>
        <hashTree>
          <UniformRandomTimer guiclass="UniformRandomTimerGui" testclass="UniformRandomTimer" testname="think time" enabled="true">
            <stringProp name="ConstantTimer.delay">800</stringProp>
            <stringProp name="RandomTimer.range">1500</stringProp>
          </UniformRandomTimer><hashTree/>
        </hashTree>"""


def csv(name, fname, var):
    return f"""
    <CSVDataSet guiclass="TestBeanGUI" testclass="CSVDataSet" testname="{name}" enabled="true">
      <stringProp name="filename">${{__P(dir)}}/{fname}</stringProp>
      <stringProp name="variableNames">{var}</stringProp>
      <boolProp name="ignoreFirstLine">false</boolProp>
      <stringProp name="delimiter">,</stringProp>
      <boolProp name="quotedData">false</boolProp>
      <boolProp name="recycle">true</boolProp>
      <boolProp name="stopThread">false</boolProp>
      <stringProp name="shareMode">shareMode.all</stringProp>
    </CSVDataSet><hashTree/>"""


qc = [
    ("QC home bootstrap", f"/api/v1/quick-commerce/bootstrap?{Q}"),
    ("QC home data", f"/api/v1/quick-commerce/home?{Q}"),
    ("QC business categories", f"/api/v1/quick-commerce/business-categories?{Q}&amp;hideEmpty=true"),
    ("QC categories", "/api/v1/quick-commerce/categories"),
    ("QC products list", f"/api/v1/quick-commerce/products?{Q}&amp;limit=20"),
    ("QC product detail", f"/api/v1/quick-commerce/products/${{pid}}?{Q}"),
    ("QC stores list", f"/api/v1/quick-commerce/stores?{Q}"),
    ("QC store detail", f"/api/v1/quick-commerce/stores/${{sid}}?{Q}"),
    ("QC delivery options", "/api/v1/quick-commerce/delivery-options"),
]
food = [
    ("Food restaurants list", f"/api/v1/food/restaurant/restaurants?{Q}"),
    ("Food public foods", "/api/v1/food/restaurant/public/foods"),
    ("Food offers", "/api/v1/food/restaurant/offers"),
    ("Food categories", "/api/v1/food/restaurant/categories/public"),
    ("Food hero banners", "/api/v1/food/hero-banners/public"),
    ("Food restaurant detail", "/api/v1/food/restaurant/restaurants/${rid}"),
    ("Food restaurant menu", "/api/v1/food/restaurant/restaurants/${rid}/menu"),
    ("Food outlet timings", "/api/v1/food/restaurant/restaurants/${rid}/outlet-timings"),
    ("Food speed options", "/api/v1/food/restaurant/delivery-speed-options"),
]


def journey(name, steps):
    body = "".join(sampler(n, p) for n, p in steps)
    return f"""
      <GenericController guiclass="LogicControllerGui" testclass="GenericController" testname="{name}" enabled="true"/>
      <hashTree>{body}
      </hashTree>"""


jmx = f"""<?xml version="1.0" encoding="UTF-8"?>
<jmeterTestPlan version="1.2" properties="5.0" jmeter="5.6.3">
  <hashTree>
    <TestPlan guiclass="TestPlanGui" testclass="TestPlan" testname="Buddy read-only customer load" enabled="true">
      <boolProp name="TestPlan.functional_mode">false</boolProp>
      <boolProp name="TestPlan.serialize_threadgroups">false</boolProp>
    </TestPlan>
    <hashTree>
      <ConfigTestElement guiclass="HttpDefaultsGui" testclass="ConfigTestElement" testname="HTTP defaults" enabled="true">
        <elementProp name="HTTPsampler.Arguments" elementType="Arguments" guiclass="HTTPArgumentsPanel" testclass="Arguments" enabled="true"><collectionProp name="Arguments.arguments"/></elementProp>
        <stringProp name="HTTPSampler.domain">${{__P(host,sooperbuddy.in)}}</stringProp>
        <stringProp name="HTTPSampler.protocol">https</stringProp>
        <stringProp name="HTTPSampler.connect_timeout">10000</stringProp>
        <stringProp name="HTTPSampler.response_timeout">30000</stringProp>
      </ConfigTestElement><hashTree/>
      <HeaderManager guiclass="HeaderPanel" testclass="HeaderManager" testname="headers" enabled="true">
        <collectionProp name="HeaderManager.headers">
          <elementProp name="" elementType="Header"><stringProp name="Header.name">Accept</stringProp><stringProp name="Header.value">application/json, text/plain, */*</stringProp></elementProp>
          <elementProp name="" elementType="Header"><stringProp name="Header.name">Accept-Encoding</stringProp><stringProp name="Header.value">gzip, deflate</stringProp></elementProp>
          <elementProp name="" elementType="Header"><stringProp name="Header.name">User-Agent</stringProp><stringProp name="Header.value">Buddy-JMeter-LoadTest/1.0</stringProp></elementProp>
        </collectionProp>
      </HeaderManager><hashTree/>{csv("products", "products.csv", "pid")}{csv("stores", "stores.csv", "sid")}{csv("restaurants", "restaurants.csv", "rid")}
      <ThreadGroup guiclass="ThreadGroupGui" testclass="ThreadGroup" testname="Customers" enabled="true">
        <stringProp name="ThreadGroup.on_sample_error">continue</stringProp>
        <elementProp name="ThreadGroup.main_controller" elementType="LoopController" guiclass="LoopControlPanel" testclass="LoopController" enabled="true">
          <boolProp name="LoopController.continue_forever">false</boolProp>
          <intProp name="LoopController.loops">-1</intProp>
        </elementProp>
        <stringProp name="ThreadGroup.num_threads">${{__P(users,10)}}</stringProp>
        <stringProp name="ThreadGroup.ramp_time">${{__P(ramp,10)}}</stringProp>
        <boolProp name="ThreadGroup.scheduler">true</boolProp>
        <stringProp name="ThreadGroup.duration">${{__P(duration,60)}}</stringProp>
        <stringProp name="ThreadGroup.delay"></stringProp>
        <boolProp name="ThreadGroup.same_user_on_next_iteration">false</boolProp>
      </ThreadGroup>
      <hashTree>
        <HTTPSamplerProxy guiclass="HttpTestSampleGui" testclass="HTTPSamplerProxy" testname="Website index.html" enabled="true">
          <elementProp name="HTTPsampler.Arguments" elementType="Arguments" guiclass="HTTPArgumentsPanel" testclass="Arguments" enabled="true"><collectionProp name="Arguments.arguments"/></elementProp>
          <stringProp name="HTTPSampler.path">/</stringProp>
          <stringProp name="HTTPSampler.method">GET</stringProp>
          <boolProp name="HTTPSampler.use_keepalive">true</boolProp>
        </HTTPSamplerProxy><hashTree/>
        <RandomController guiclass="RandomControlGui" testclass="RandomController" testname="50% Quick Commerce / 50% Food" enabled="true">
          <intProp name="InterleaveControl.style">1</intProp>
        </RandomController>
        <hashTree>{journey("Quick Commerce journey", qc)}{journey("Food journey", food)}
        </hashTree>
      </hashTree>
    </hashTree>
  </hashTree>
</jmeterTestPlan>
"""
open("buddy-readonly-load.jmx", "w", encoding="utf8").write(jmx)
print("ok")
